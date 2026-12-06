import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { packageSourceKey } from '../../utils/source-key.ts';
import { currentPlatform, type StandalonePackageRecord } from '../../deployment/standalone-manifest.ts';
import type { StandalonePlacement } from './plan-standalone-packages.ts';

export type CopyStandalonePackagesOptions = {
	/**
	 * Conditions the build resolved with that no runtime applies by default, such as `edge-light` from
	 * `--conditions`. Each copied export map is pinned to their targets, so a plain `node` or `bun` run loads the files
	 * the build did.
	 */
	pinnedConditions: readonly string[];
	/**
	 * The names of the packages `build.standalone.include` lists, copied whole, type declarations and source maps
	 * included: a package named there may read them at runtime, as `typescript` reads its `lib.*.d.ts`.
	 */
	whole?: ReadonlySet<string>;
};

export type CopiedStandalonePackages = {
	packages: StandalonePackageRecord[];
	/** The source key of each compiled file, by the key of the file the copy wrote for it. */
	keys: Record<string, string>;
};

const TYPESCRIPT_SOURCE = /(?<!\.d)\.(?:[cm]?ts|tsx)$|\.jsx$/u;
/** Type declarations and source maps, which serve an editor and a debugger: no start loads them. */
const EDITOR_ONLY_FILE = /\.d\.[cm]?ts$|\.map$/u;

/**
 * Writes each placed package into `<serverDir>/node_modules/`, as real folders and files, never links.
 *
 * @remarks
 * An installed package is copied whole, through {@link fileSystem.cloneFile}, which clones where the file system can,
 * but for its own `node_modules`, since the plan places every dependency, and its type declarations and source maps,
 * which are often as large as its code and which no start loads, unless `build.standalone.include` names it. A workspace package's own folder ships
 * TypeScript, which Node refuses to strip under `node_modules`, so its TypeScript and JSX modules are compiled to
 * JavaScript, as the published packages are: `.ts`, `.tsx` and `.jsx` become `.js`, `.mts` `.mjs` and `.cts` `.cjs`,
 * and every relative specifier and export map target is renamed with them. Its tests and fixtures stay behind. A
 * compiled file keeps the source key of its source, which the copy returns, so a start keys it as the build did.
 */
export async function copyStandalonePackages(
	placements: readonly StandalonePlacement[],
	serverDir: string,
	options: CopyStandalonePackagesOptions,
): Promise<CopiedStandalonePackages> {
	const { transformSync } = await import('rolldown/experimental');
	const nodeModules = path.join(serverDir, 'node_modules');
	fileSystem.remove(nodeModules);
	const keys: Record<string, string> = {};
	const packages: StandalonePackageRecord[] = [];
	for (const placement of placements) {
		const destination = path.join(nodeModules, placement.path);
		let native = false;
		const keepEditorFiles = options.whole?.has(placement.name) === true;
		for (const relative of listPackageFiles(placement.dir, placement.workspace, keepEditorFiles)) {
			const source = path.join(placement.dir, relative);
			native ||= relative.endsWith('.node');
			if (placement.workspace && TYPESCRIPT_SOURCE.test(relative)) {
				const compiled = toRuntimePath(relative);
				const result = transformSync(source, fileSystem.readFileSync(source));
				if (result.errors.length > 0) {
					throw new Error(
						`Cannot compile ${source} for dist/server/node_modules: ${result.errors[0]!.message}`,
					);
				}
				fileSystem.write(path.join(destination, compiled), renameRelativeSpecifiers(result.code));
				keys[packageSourceKey(`${placement.name}@${placement.version}/${compiled}`)] = packageSourceKey(
					`${placement.name}@${placement.version}/${relative}`,
				);
				continue;
			}
			fileSystem.ensureDir(path.dirname(path.join(destination, relative)));
			fileSystem.cloneFile(source, path.join(destination, relative));
		}
		const manifestPath = path.join(destination, 'package.json');
		const manifest = JSON.parse(fileSystem.readFileSync(manifestPath)) as Record<string, unknown>;
		const rewritten = rewriteManifest(manifest, placement.workspace, options.pinnedConditions);
		if (rewritten !== manifest) fileSystem.write(manifestPath, `${JSON.stringify(rewritten, null, '\t')}\n`);
		packages.push({
			name: placement.name,
			version: placement.version,
			path: placement.path,
			...(native ? { native: currentPlatform() } : {}),
		});
	}
	return { packages, keys };
}

/**
 * The files of a package folder, relative to it, but for nested `node_modules`, type declarations, source maps and a
 * workspace package's tests.
 *
 * @remarks
 * A package outside every `node_modules` folder (a workspace package, a `link:` or `file:` dependency, an `npm link`)
 * is a source folder, not a published package, so its dotfiles and dot-folders stay behind: `.env*` and `.git` would
 * otherwise put secrets and history into `dist/`. An installed package is copied as it was published.
 *
 * A symbolic link is listed as the file or folder it leads to, when that stays inside the package's real folder and,
 * for a source folder, no part of its path there starts with a dot. A link that leads nowhere, or back to a folder the
 * walk is already inside, is left behind. A link out of the package fails the build for a source folder, whose author
 * can fix or remove it, and is left behind for an installed package, which nobody downstream can change.
 */
function listPackageFiles(dir: string, workspace: boolean, keepEditorFiles: boolean): string[] {
	const files: string[] = [];
	const sourceFolder = !dir.split('/').includes('node_modules');
	const root = fileSystem.realpath(dir);
	const walk = (relativeDir: string, ancestors: readonly string[]) => {
		for (const entry of fileSystem.readdir(path.join(dir, relativeDir))) {
			const relative = relativeDir ? `${relativeDir}/${entry.name}` : entry.name;
			if (entry.name === 'node_modules' || (workspace && isWorkspaceOnly(relative, entry.name))) continue;
			if (sourceFolder && entry.name.startsWith('.')) continue;
			let real = path.join(ancestors.at(-1)!, entry.name);
			let directory = entry.isDirectory;
			if (entry.isSymbolicLink) {
				const target = linkTarget(path.join(dir, relative), root, sourceFolder);
				if (target === undefined || ancestors.includes(target)) continue;
				real = target;
				directory = fileSystem.isDirectory(target);
			}
			if (directory) walk(relative, [...ancestors, real]);
			else if (keepEditorFiles || !EDITOR_ONLY_FILE.test(entry.name)) files.push(relative);
		}
	};
	walk('', [root]);
	return files;
}

/**
 * The real path inside the package folder `root` that `link` leads to, or `undefined` when the copy leaves it behind:
 * it leads to nothing, around a loop of links, out of an installed package, or, in a source folder, into a dotfile or
 * a dot-folder.
 *
 * @throws When `link` leads out of a source folder, whose target, such as the repository's `.env`, would otherwise reach
 * `dist/`.
 */
function linkTarget(link: string, root: string, sourceFolder: boolean): string | undefined {
	let target: string;
	try {
		target = fileSystem.realpath(link);
	} catch (error) {
		if (error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ELOOP')) {
			return undefined;
		}
		throw error;
	}
	if (!path.isWithin(root, target)) {
		if (!sourceFolder) return undefined;
		throw new Error(
			`${link} links to ${target}, outside the package, which the standalone build copies into dist/server/node_modules. Copy the file into the package or remove the link.`,
		);
	}
	const hidden = path
		.relative(root, target)
		.split('/')
		.some((part) => part.startsWith('.'));
	return sourceFolder && hidden ? undefined : target;
}

/** Whether a workspace package path is a test, a fixture or a test helper, which no published package ships. */
function isWorkspaceOnly(relative: string, name: string): boolean {
	return (
		['__fixtures__', '__screenshots__', '__tests__', 'test', 'tests'].includes(name) ||
		/\.(?:test|spec)(?:-[^./]+)?\.[^/]+$/iu.test(relative) ||
		/\.test-fixtures?\.[^/]+$/iu.test(relative)
	);
}

function toRuntimePath(relative: string): string {
	return relative.replace(/\.(mts|cts|tsx|ts|jsx)$/u, (_match, extension: string) =>
		extension === 'mts' ? '.mjs' : extension === 'cts' ? '.cjs' : '.js',
	);
}

/** Renames each relative specifier that names a TypeScript or JSX module to the module the copy compiles it to. */
function renameRelativeSpecifiers(code: string): string {
	return code.replace(
		/(["'`])(\.{1,2}\/[^"'`\n\r]+?)(?<!\.d)\.(mts|cts|tsx|ts|jsx)\1/gu,
		(_match, quote: string, specifier: string, extension: string) =>
			`${quote}${toRuntimePath(`${specifier}.${extension}`)}${quote}`,
	);
}

/**
 * The copied package's manifest: its runtime targets renamed to compiled modules for a workspace package, and its
 * export maps pinned to `pinnedConditions`; `manifest` itself when neither changes anything.
 *
 * @remarks
 * The build matched a conditional object's keys in order, `pinnedConditions` among them, so the first of those it
 * lists matched whatever the earlier keys did not. Pinning turns it into `default`, which a plain run matches the same
 * way, and drops the keys after it, which the build never reached: `{ "import": "./esm.js", "edge-light":
 * "./edge.cjs" }` becomes `{ "import": "./esm.js", "default": "./edge.cjs" }`, and an object that lists it first
 * becomes its target. `types` targets are left as they are.
 */
function rewriteManifest(
	manifest: Record<string, unknown>,
	workspace: boolean,
	pinnedConditions: readonly string[],
): Record<string, unknown> {
	if (!workspace && pinnedConditions.length === 0) return manifest;
	const rewrite = (value: unknown, key?: string): unknown => {
		if (typeof value === 'string') return workspace && key !== 'types' ? toRuntimeTarget(value) : value;
		if (Array.isArray(value)) return value.map((item) => rewrite(item, key));
		if (value === null || typeof value !== 'object') return value;
		let entries = Object.entries(value);
		const at = entries.findIndex(([condition]) => condition === 'default' || pinnedConditions.includes(condition));
		if (at >= 0 && entries[at]![0] !== 'default') {
			const [condition, target] = entries[at]!;
			if (at === 0) return rewrite(target, condition);
			entries = [...entries.slice(0, at), ['default', target]];
		}
		return Object.fromEntries(entries.map(([condition, target]) => [condition, rewrite(target, condition)]));
	};
	const rewritten: Record<string, unknown> = { ...manifest };
	for (const field of ['exports', 'imports']) {
		if (field in manifest) rewritten[field] = rewrite(manifest[field]);
	}
	if (workspace) {
		for (const field of ['main', 'module']) {
			const target = manifest[field];
			if (typeof target === 'string' && TYPESCRIPT_SOURCE.test(target)) rewritten[field] = toRuntimePath(target);
		}
	}
	return rewritten;
}

/**
 * An export map target renamed to the module the copy compiles it to.
 *
 * @remarks
 * Unlike `main`, an `imports` target without `./` names a package, not a file of this one, so it stays as it is.
 */
function toRuntimeTarget(target: string): string {
	return target.startsWith('./') && TYPESCRIPT_SOURCE.test(target) ? toRuntimePath(target) : target;
}
