import { isDevelopmentRuntime, isPathInside } from '@ecopages/core/build';
import { requireAppRuntime, type IntegrationRuntimeContext } from '@ecopages/core/integration';
import type { EcoBuildFilter, EcoBuildPlugin, EcoBuildPluginBuilder } from '@ecopages/core/integration/build';
import { fileSystem } from '@ecopages/file-system';
import MagicString from 'magic-string';
import { createBrowserStub } from './browser-stubs.ts';
import {
	assertDeclaresNothing,
	createClientModuleId,
	createDeclaredId,
	findDeclaredCalls,
	mayDeclareCalls,
	readModuleOutline,
	SERVER_PACKAGE,
	type DeclaredCall,
} from './find-calls.ts';
import { writeFlightModule } from './flight-module.ts';
import { functionRoots, isCallable } from './function-registry.ts';
import { walkServerModule } from './server-walk.ts';

type AppConfig = IntegrationRuntimeContext['appConfig'];

const SCRIPT = /\.[cm]?[jt]sx?(?:\?.*)?$/;
const SOURCE_MODULES: EcoBuildFilter = { filter: SCRIPT, exclude: /^\0|\/node_modules\// };
const BROWSER_MODULES: EcoBuildFilter = { filter: SCRIPT, exclude: /^\0/ };

/** What another loader turns into script, such as MDX. */
const OTHER_MODULES: EcoBuildFilter = { filter: /^[^\0]/, exclude: SCRIPT };

const fileOf = (id: string): string => id.replace(/[?#].*$/, '');

const FLIGHT = '__ecoFlight';
const MARK = '__ecoMarkClientReference';

function finish(source: MagicString, id: string): { code: string; map: unknown } {
	return {
		code: source.toString(),
		map: source.generateMap({ source: id, includeContent: true, hires: 'boundary' }),
	};
}

/**
 * Marks the islands of a module, or all a `'use client'` module exports, so a server part can hold them as references.
 * Returns whether there was one.
 */
function markClientExports(source: MagicString, code: string, file: string, moduleId: string): boolean {
	const mark = (value: string, name: string) =>
		`${MARK}(${value}, ${JSON.stringify(moduleId)}, ${JSON.stringify(name)})`;
	const { directive, exports, islands } = readModuleOutline(file, code);
	const exported = [...islands].filter((island): island is [string, string] => island[1] !== undefined);
	if (!directive && exported.length === 0) return false;
	for (const [local, name] of exported) {
		if (local === 'default')
			throw new Error(
				`${file} exports an island with no name. Write "export const Name = eco.component({ island, ... })".`,
			);
		source.append(`\n${mark(local, name)};`);
	}
	for (const entry of exports) {
		if (entry.form === 'declaration') {
			source.append(`\n${mark(entry.local, entry.name)};`);
		} else if (entry.form === 'expression') {
			source.appendLeft(entry.start, `${MARK}(`);
			source.appendRight(entry.end, `, ${JSON.stringify(moduleId)}, ${JSON.stringify(entry.name)})`);
		} else {
			const marked = entry.names.map(({ local, name }, index) => ({ value: mark(local, name), name, index }));
			source.overwrite(
				entry.start,
				entry.end,
				`${marked.map(({ value, index }) => `const __ecoClient${index} = ${value};`).join(' ')} export { ${marked.map(({ name, index }) => `__ecoClient${index} as ${name}`).join(', ')} };`,
			);
		}
	}
	source.append(`\nimport { markClientReference as ${MARK} } from '${SERVER_PACKAGE}/runtime/client-reference';\n`);
	return true;
}

/** Adds the identity of each call, and the Flight runtime to those that need it. Returns whether one did. */
function identifyCalls(
	source: MagicString,
	file: string,
	calls: readonly DeclaredCall[],
	reachesClient: boolean,
): boolean {
	let importsFlight = false;
	for (const { exportName: name, argumentEnd, needsFlight } of calls) {
		const flight = reachesClient || needsFlight;
		importsFlight ||= flight;
		const identity = JSON.stringify({ id: createDeclaredId(file, name), name, file });
		source.appendLeft(argumentEnd, `, ${identity}${flight ? `, ${FLIGHT}` : ''}`);
	}
	return importsFlight;
}

/**
 * Gives each server part, server function, island and `'use client'` export its identity in the server build.
 *
 * @remarks
 * The identity is an argument after the author's own, so the module stays the one the author wrote. A part or function
 * that needs Flight also gets the Flight runtime there, so a build without one loads none of it.
 */
export function createServerIdentityPlugin(app: AppConfig): EcoBuildPlugin {
	return {
		name: 'ecopages-react-server-identity',
		environments: ['server'],
		setup(build) {
			build.transform(OTHER_MODULES, (code, id) => assertDeclaresNothing(fileOf(id), code));
			build.transform(SOURCE_MODULES, async (code, id) => {
				const declares = mayDeclareCalls(code);
				const mayBeClient = code.includes('use client') || code.includes('island');
				if (!declares && !mayBeClient) return undefined;
				const filePath = fileOf(id);
				const file = requireAppRuntime(app).sourceKeys.key(filePath);
				const source = new MagicString(code, { filename: id });
				const calls = declares ? findDeclaredCalls(filePath, code) : [];
				if (calls.length === 0) {
					const marked = markClientExports(source, code, filePath, createClientModuleId(file));
					return marked ? finish(source, id) : undefined;
				}
				const reachesClient = (await walkServerModule(build, filePath, app.rootDir)).clientModules.length > 0;
				if (identifyCalls(source, file, calls, reachesClient)) {
					source.append(
						`\nimport { flight as ${FLIGHT} } from ${JSON.stringify(await writeFlightModule(app))};\n`,
					);
				}
				return finish(source, id);
			});
		},
	};
}

/** Refuses a declaration the build would not transform, or whose function it would not find. */
function assertDeclaredInApp(file: string, calls: readonly DeclaredCall[], roots: readonly string[]): void {
	const namesOf = (declared: readonly DeclaredCall[]) => declared.map(({ exportName }) => exportName).join(', ');
	if (file.includes('/node_modules/')) {
		throw new Error(
			`${file} declares ${namesOf(calls)} in an installed package. The build changes only the app and the packages linked to it, so declare them in the app and call the package from there.`,
		);
	}
	const callable = calls.filter(isCallable);
	if (callable.length === 0 || roots.some((root) => isPathInside(file, root))) return;
	throw new Error(
		`${file} declares ${namesOf(callable)}, and the build finds functions only in ${roots.join(', ')}. Move the file there, or list its package in the app's package.json.`,
	);
}

/** The source map of a stub. Without one, the map of the module it replaces would stay, with the server code in it. */
const NO_SOURCES = { version: 3, sources: [], names: [], mappings: '' };

/**
 * The stub the browser gets in place of the module `file`, or `undefined` when that declares no part or function.
 *
 * @param source - The module as its author wrote it. Other plugins remove the server imports a stub is made without.
 */
export async function readBrowserStub(
	app: AppConfig,
	build: Pick<EcoBuildPluginBuilder, 'resolve' | 'addWatchFile'>,
	file: string,
	source: string,
): Promise<string | undefined> {
	if (!mayDeclareCalls(source)) return undefined;
	const calls = findDeclaredCalls(file, source);
	if (calls.length === 0) return undefined;
	assertDeclaredInApp(file, calls, functionRoots(app));
	const { sourceKeys } = requireAppRuntime(app);
	const clientModules = (await walkServerModule(build, file, app.rootDir)).clientModules.map((use) => ({
		...use,
		id: createClientModuleId(sourceKeys.key(use.file)),
	}));
	const fastRefresh = isDevelopmentRuntime() && isPathInside(file, app.absolutePaths.srcDir);
	return createBrowserStub(sourceKeys.key(file), calls, clientModules, fastRefresh);
}

/**
 * Puts a stub in place of each module that declares server parts or functions in the browser build.
 *
 * @remarks
 * The stub imports nothing the module imported but its client modules, so a database module behind a part never enters
 * the browser graph. It reads the file, because another plugin may have changed `code` already: without its server
 * imports a module may no longer look like one that declares anything.
 */
export function createBrowserStubPlugin(app: AppConfig): EcoBuildPlugin {
	return {
		name: 'ecopages-react-server-browser-stubs',
		environments: ['browser'],
		setup(build) {
			build.transform(OTHER_MODULES, (code, id) => assertDeclaresNothing(fileOf(id), code));
			build.transform(BROWSER_MODULES, async (code, id) => {
				const file = fileOf(id);
				if (!fileSystem.exists(file)) return assertDeclaresNothing(file, code);
				if (file.includes('/node_modules/') && !mayDeclareCalls(code)) return undefined;
				const stub = await readBrowserStub(app, build, file, fileSystem.readFileSync(file));
				return stub === undefined ? undefined : { code: stub, map: NO_SOURCES };
			});
		},
	};
}
