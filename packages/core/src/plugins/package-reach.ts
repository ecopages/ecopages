import { fileSystem } from '@ecopages/file-system';
import { parseSync } from 'oxc-parser';
import { contentHash } from '../utils/content-hash.ts';

/** A module or file that a module loads by a literal specifier, in source order. */
export type ModuleLoad = {
	specifier: string;
	/** Whether an `import()` loads it, which runs later or never. */
	dynamic: boolean;
	/** Whether the statement binds nothing, as in `import './panel.css'`. */
	sideEffect: boolean;
	/** Whether it carries import attributes, such as `with { type: 'json' }`. */
	attributed: boolean;
};

const MODULE_SYNTAX = /\b(?:import|export)\b/u;
const IMPORT_ATTRIBUTES = /\b(?:with|assert)\s*:?\s*\{/u;
const STRING_LITERAL = /^(['"`])([^'"`$\\]+)\1$/u;

const loadsByFile = new Map<string, { hash: string; loads: readonly ModuleLoad[] }>();

function parseModuleLoads(file: string, source: string): readonly ModuleLoad[] {
	if (!MODULE_SYNTAX.test(source)) return [];
	const { staticImports, staticExports, dynamicImports } = parseSync(file, source).module;
	const loads: Array<ModuleLoad & { start: number }> = [];
	const add = (
		{ start, end }: { start: number; end: number },
		request: { end: number },
		load: Pick<ModuleLoad, 'specifier' | 'dynamic' | 'sideEffect'>,
	) => loads.push({ ...load, start, attributed: IMPORT_ATTRIBUTES.test(source.slice(request.end, end)) });
	for (const statement of staticImports) {
		const { moduleRequest, entries } = statement;
		if (entries.length > 0 && entries.every((entry) => entry.isType)) continue;
		const sideEffect = entries.length === 0;
		add(statement, moduleRequest, { specifier: moduleRequest.value, dynamic: false, sideEffect });
	}
	for (const statement of staticExports) {
		const request = statement.entries.find((entry) => entry.moduleRequest && !entry.isType)?.moduleRequest;
		if (request) add(statement, request, { specifier: request.value, dynamic: false, sideEffect: false });
	}
	for (const expression of dynamicImports) {
		const { moduleRequest } = expression;
		const specifier = STRING_LITERAL.exec(source.slice(moduleRequest.start, moduleRequest.end).trim())?.[2];
		if (specifier !== undefined) add(expression, moduleRequest, { specifier, dynamic: true, sideEffect: false });
	}
	return loads.sort((left, right) => left.start - right.start).map(({ start: _start, ...load }) => load);
}

/**
 * Lists what a module loads: its imports, the modules it exports from, and each `import()` of a literal.
 *
 * @remarks
 * A type-only import or export loads nothing. A `require()` is not listed. Kept per file by the content of `source`.
 */
export function readModuleLoads(file: string, source: string): readonly ModuleLoad[] {
	const hash = contentHash(source, 16);
	const known = loadsByFile.get(file);
	if (known?.hash === hash) return known.loads;
	const loads = parseModuleLoads(file, source);
	loadsByFile.set(file, { hash, loads });
	return loads;
}

/**
 * How a walk through package modules goes on from one load.
 *
 * @returns `true` when the load is what the walk looks for, the module to walk next, or `undefined` to stop there.
 */
export type FollowLoad = (importer: string, load: ModuleLoad) => string | true | undefined;

/** A module on the way to what a walk looks for, with the loads of it that are what the walk looks for. */
export type ReachingModule = { module: string; loads: readonly ModuleLoad[] };

/** A walk through the modules a package module loads, looking for what its {@link FollowLoad} names. */
export type PackageReach = {
	follow: FollowLoad;
	/** Whether `file` loads what the walk looks for, itself or through the modules it loads. */
	reaches(file: string): boolean;
	/**
	 * Lists `file` and the modules it loads that reach what the walk looks for, each once: a module before those it
	 * loads, and those in source order.
	 */
	collect(file: string): readonly ReachingModule[];
};

/** An answer kept until an install, or until a file changes when the walk behind it passed a `linked` package. */
type Answer<T> = { value: T; linked: boolean };

type RegisteredReach = PackageReach & { forget(scope: 'linked' | 'all'): void };

const registeredReaches = new Map<string, RegisteredReach>();

/** Whether `file` is an installed file, which no one edits while an app runs, and not one of a linked package. */
function isInstalled(file: string): boolean {
	return file.includes('/node_modules/');
}

function readLoads(file: string): readonly ModuleLoad[] {
	let source: string;
	try {
		source = fileSystem.readFileSync(file);
	} catch {
		return [];
	}
	return readModuleLoads(file, source);
}

function createPackageReach(follow: FollowLoad, clearLookups: () => void): RegisteredReach {
	const answers = new Map<string, Answer<boolean>>();
	const collected = new Map<string, Answer<readonly ReachingModule[]>>();

	const answer = (file: string): Answer<boolean> => {
		const known = answers.get(file);
		if (known) return known;
		const importers = new Map<string, string | undefined>([[file, undefined]]);
		let linked = false;
		const reachedBy = (module: string): void => {
			for (let at: string | undefined = module; at !== undefined; at = importers.get(at)) {
				answers.set(at, { value: true, linked });
			}
		};
		for (const module of importers.keys()) {
			linked ||= !isInstalled(module);
			for (const load of readLoads(module)) {
				const next = follow(module, load);
				if (next === undefined) continue;
				const nextAnswer = next === true ? undefined : answers.get(next);
				linked ||= nextAnswer?.linked === true;
				if (next === true || nextAnswer?.value) {
					reachedBy(module);
					return answers.get(file)!;
				}
				if (!nextAnswer && !importers.has(next)) importers.set(next, module);
			}
		}
		for (const module of importers.keys()) answers.set(module, { value: false, linked });
		return answers.get(file)!;
	};

	const walk = (file: string): Answer<readonly ReachingModule[]> => {
		const modules = new Map<string, ReachingModule>();
		let linked = false;
		const pending = [file];
		for (let module = pending.pop(); module !== undefined; module = pending.pop()) {
			if (modules.has(module)) continue;
			linked ||= !isInstalled(module);
			const loads: ModuleLoad[] = [];
			const children: string[] = [];
			for (const load of readLoads(module)) {
				const next = follow(module, load);
				if (next === true) loads.push(load);
				if (next === true || next === undefined) continue;
				const nextAnswer = answer(next);
				linked ||= nextAnswer.linked;
				if (nextAnswer.value) children.push(next);
			}
			modules.set(module, { module, loads });
			pending.push(...children.reverse());
		}
		return { value: [...modules.values()], linked };
	};

	return {
		follow,
		reaches: (file) => answer(file).value,
		collect(file) {
			let known = collected.get(file);
			if (!known) collected.set(file, (known = walk(file)));
			return known.value;
		},
		forget(scope) {
			clearLookups();
			for (const kept of [answers, collected]) {
				for (const [file, { linked }] of kept) if (scope === 'all' || linked) kept.delete(file);
			}
		},
	};
}

/**
 * The walk registered under `key`, made by `create` the first time.
 *
 * @remarks
 * Answers are kept for the process, since a large app has thousands of package modules and a dev server asks again on
 * each compile. The dev server drops those that depend on a linked package when a file changes, and every one after an
 * install ({@link forgetPackageReach}).
 *
 * @param key - Names everything `create` depends on.
 */
export function getPackageReach(
	key: string,
	create: () => { follow: FollowLoad; clearLookups: () => void },
): PackageReach {
	let registered = registeredReaches.get(key);
	if (!registered) {
		const { follow, clearLookups } = create();
		registered = createPackageReach(follow, clearLookups);
		registeredReaches.set(key, registered);
	}
	return registered;
}

/** Drops the answers that depend on a `linked` package, whose files can change, or `all` of them. */
export function forgetPackageReach(scope: 'linked' | 'all'): void {
	for (const { forget } of registeredReaches.values()) forget(scope);
}
