import { path } from '@ecopages/file-system/path';
import { fileSystem, type FileStats } from '@ecopages/file-system';
import { isPathInside, isPathStrictlyInside } from '../utils/path-containment.ts';
import { CLIENT_OUTPUT_DIR, SERVER_BUNDLE_DIR } from '../utils/resolve-entry-file.ts';
import { isProductionRouteList, PRODUCTION_ROUTES_FILENAME } from './production-route-list.ts';
import { SERVER_MODULES_MANIFEST_FILENAME } from './server/server-modules-manifest.ts';
import { PRODUCTION_ASSET_LEDGER_FILENAME } from './production-asset-ledger.ts';

function describe(rootDir: string, filePath: string): string {
	return path.relative(rootDir, filePath) || '.';
}

type JsonObjectReadResult =
	{ kind: 'valid'; value: Record<string, unknown> } | { kind: 'missing' } | { kind: 'invalid'; error: unknown };

function readJsonObject(bundle: Bundle, filePath: string, label: string): JsonObjectReadResult {
	const resolved = bundle.resolve(filePath, label);
	if (resolved === undefined) {
		return { kind: 'missing' };
	}
	try {
		const parsed: unknown = JSON.parse(fileSystem.readFileSync(resolved));
		if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
			return { kind: 'invalid', error: new TypeError('Expected a JSON object.') };
		}
		return { kind: 'valid', value: parsed as Record<string, unknown> };
	} catch (error) {
		return { kind: 'invalid', error };
	}
}

function requireJsonObject(bundle: Bundle, filePath: string, label: string): Record<string, unknown> {
	const { rootDir } = bundle;
	const result = readJsonObject(bundle, filePath, label);
	if (result.kind === 'valid') return result.value;
	if (result.kind === 'missing') {
		throw new Error(
			`The production ${label} ${describe(rootDir, filePath)} is missing. Run \`ecopages build\` again.`,
		);
	}
	throw new Error(
		`The production ${label} ${describe(rootDir, filePath)} is invalid or unreadable. Run \`ecopages build\` again.`,
		{ cause: result.error },
	);
}

function requireBuildId(rootDir: string, filePath: string, payload: Record<string, unknown>): string {
	if (typeof payload.buildId !== 'string' || payload.buildId.length === 0) {
		throw new Error(`${describe(rootDir, filePath)} is missing a build id. Run \`ecopages build\` again.`);
	}
	return payload.buildId;
}

function requireMatchingBuildId(
	rootDir: string,
	buildId: string,
	deployManifestPath: string,
	filePath: string,
	payload: Record<string, unknown>,
): void {
	if (requireBuildId(rootDir, filePath, payload) !== buildId) {
		throw new Error(
			`Production manifests disagree on the build id (${describe(rootDir, deployManifestPath)} vs ${describe(rootDir, filePath)}). Run \`ecopages build\` again.`,
		);
	}
}

/** A file a manifest lists, which the check requires inside the bundle and on disk. */
type ListedFile = { file: string; label: string; listedBy: string };

/**
 * The selected bundle: the `distDir` folder, which may itself be a link, as named and as its real folder.
 *
 * @remarks
 * A file is followed through links only while they stay in the bundle's real folder, so a link to a sibling file is
 * reported without touching what it links to. A link target is followed one segment at a time, from the real folder
 * holding the link or, for an absolute target, from the root of the file system, as the system resolves it: a `..`
 * after a linked folder climbs from where that link leads. The walk enters only the bundle's real folder and the
 * folders on the way to it or to the bundle as named, so it never touches a file outside the bundle; reaching the
 * bundle as named continues from its real folder, however the system spells that path.
 */
class Bundle {
	readonly rootDir: string;
	readonly dir: string;
	private realDir: string | undefined;

	constructor(rootDir: string, dir: string) {
		this.rootDir = rootDir;
		this.dir = dir;
	}

	/** Fails for a listed file that is not in the bundle, by its path alone. */
	requireListed({ file, listedBy }: ListedFile): void {
		if (!isPathStrictlyInside(file, this.dir)) {
			throw new Error(
				`${describe(this.rootDir, listedBy)} lists ${describe(this.rootDir, file)}, which is outside ${describe(this.rootDir, this.dir)}. Run \`ecopages build\` again.`,
			);
		}
	}

	/** The real path of `file`, a path in the bundle, or `undefined` when it does not exist. */
	resolve(file: string, label: string): string | undefined {
		const realDir = this.real();
		if (realDir === undefined) return undefined;
		const outside = new Error(
			`The production ${label} ${describe(this.rootDir, file)} links outside ${describe(this.rootDir, this.dir)}. Run \`ecopages build\` again.`,
		);
		const onTheWay = (candidate: string) =>
			isPathInside(candidate, realDir) || [realDir, this.dir].some((dir) => isPathInside(dir, candidate));
		const pending = path.relative(this.dir, file).split('/').filter(Boolean);
		let resolved = realDir;
		for (let links = 0; pending.length > 0;) {
			const segment = pending.shift()!;
			if (segment === '..') {
				resolved = path.dirname(resolved);
				continue;
			}
			const next = path.join(resolved, segment);
			if (next === this.dir) {
				resolved = realDir;
				continue;
			}
			if (!onTheWay(next)) throw outside;
			const stats = lstatOrUndefined(next);
			if (!stats) return undefined;
			if (!stats.isSymbolicLink) {
				resolved = next;
				continue;
			}
			if (++links > MAX_LINKS) throw outside;
			const target = fileSystem.readlink(next);
			const root = path.isAbsolute(target) ? path.parse(target).root : '';
			if (root !== '') resolved = root;
			pending.unshift(
				...target
					.slice(root.length)
					.split('/')
					.filter((part) => part !== '' && part !== '.'),
			);
		}
		if (!isPathInside(resolved, realDir)) throw outside;
		return resolved;
	}

	/** Fails for a file of the bundle that does not exist. */
	require(file: string, label: string): string {
		const resolved = this.resolve(file, label);
		if (resolved === undefined) {
			throw new Error(
				`The production ${label} ${describe(this.rootDir, file)} is missing. Run \`ecopages build\` again.`,
			);
		}
		return resolved;
	}

	private real(): string | undefined {
		if (this.realDir === undefined && fileSystem.exists(this.dir)) this.realDir = fileSystem.realpath(this.dir);
		return this.realDir;
	}
}

/** The links a path in the bundle may pass through, past which it is taken for a loop. */
const MAX_LINKS = 40;

function lstatOrUndefined(file: string): FileStats | undefined {
	try {
		return fileSystem.lstat(file);
	} catch {
		return undefined;
	}
}

/** The listed strings of `values`, each resolved with `resolvePath`. */
function listed(
	values: Iterable<unknown>,
	resolvePath: (relativePath: string) => string,
	label: string,
	listedBy: string,
): ListedFile[] {
	return [...values].flatMap((value) =>
		typeof value === 'string' ? [{ file: resolvePath(value), label, listedBy }] : [],
	);
}

function listServerModules(
	bundle: Bundle,
	serverDir: string,
	buildId: string,
	deployManifestPath: string,
): ListedFile[] {
	const { rootDir } = bundle;
	const serverModulesPath = path.join(serverDir, SERVER_MODULES_MANIFEST_FILENAME);
	const serverModules = requireJsonObject(bundle, serverModulesPath, 'server-modules map');
	requireMatchingBuildId(rootDir, buildId, deployManifestPath, serverModulesPath, serverModules);
	const modules = serverModules.modules;
	if (!modules || typeof modules !== 'object' || Array.isArray(modules)) {
		throw new Error(
			`${describe(rootDir, serverModulesPath)} is missing a modules map. Run \`ecopages build\` again.`,
		);
	}
	return listed(
		Object.values(modules),
		(relativePath) => path.join(serverDir, relativePath),
		'server module',
		serverModulesPath,
	);
}

/** The outputs of one record of the ledger (`shells`, `packagedDependencies`) that are files. */
function replayedOutputs(record: unknown): unknown[] {
	if (typeof record !== 'object' || record === null) return [];
	return Object.values(record).flatMap((assets: unknown) =>
		Array.isArray(assets)
			? assets.flatMap((asset: { filepath?: unknown; inline?: unknown }) =>
					asset?.filepath && !asset.inline ? [asset.filepath] : [],
				)
			: [],
	);
}

function listAssetOutputs(
	bundle: Bundle,
	serverDir: string,
	buildId: string,
	deployManifestPath: string,
): ListedFile[] {
	const { rootDir } = bundle;
	const ledgerPath = path.join(serverDir, PRODUCTION_ASSET_LEDGER_FILENAME);
	const ledger = requireJsonObject(bundle, ledgerPath, 'asset ledger');
	requireMatchingBuildId(rootDir, buildId, deployManifestPath, ledgerPath, ledger);
	const entryOutputs = Array.isArray(ledger.entries)
		? ledger.entries.flatMap((entry: { asset?: { filepath?: unknown } }) => entry.asset?.filepath ?? [])
		: [];
	const browserOutputs = Array.isArray(ledger.browserOutputs) ? ledger.browserOutputs : [];
	const clientDir = path.join(bundle.dir, CLIENT_OUTPUT_DIR);
	const scriptUrls =
		typeof ledger.htmlPageModuleScriptUrls === 'object' && ledger.htmlPageModuleScriptUrls !== null
			? Object.values(ledger.htmlPageModuleScriptUrls)
			: [];
	return [
		...listed(
			[
				...entryOutputs,
				...browserOutputs,
				...replayedOutputs(ledger.shells),
				...replayedOutputs(ledger.packagedDependencies),
			],
			(relativePath) => path.resolve(rootDir, relativePath),
			'asset output',
			ledgerPath,
		),
		...listed(
			scriptUrls,
			(url) => path.resolve(clientDir, url.replace(/^\/+/, '').split(/[?#]/, 1)[0] ?? ''),
			'asset output',
			ledgerPath,
		),
	];
}

/**
 * Checks that `dist/` is a complete production export: one build id across its
 * manifests, and every listed output exists. It does not read sources.
 *
 * @remarks
 * Every file the manifests list must lie in the bundle, checked by path before any listed file is touched, and a file
 * of the bundle is followed through links only while they stay in it ({@link Bundle}); the bundle's own folder may be
 * a link, as `dist -> release` is.
 */
export function assertProductionDistComplete(rootDir: string, distDir: string): void {
	const resolvedRoot = path.resolve(rootDir);
	const bundle = new Bundle(resolvedRoot, path.resolve(resolvedRoot, distDir));
	const serverDir = path.join(bundle.dir, SERVER_BUNDLE_DIR);
	const deployManifestPath = path.join(serverDir, 'manifest.json');
	const deployManifest = requireJsonObject(bundle, deployManifestPath, 'bundle manifest');
	const buildId = requireBuildId(resolvedRoot, deployManifestPath, deployManifest);

	if (typeof deployManifest.serverEntry !== 'string' || deployManifest.serverEntry.length === 0) {
		throw new Error(
			`${describe(resolvedRoot, deployManifestPath)} is missing a server entry. Run \`ecopages build\` again.`,
		);
	}
	const files: ListedFile[] = [
		{ file: path.join(serverDir, deployManifest.serverEntry), label: 'server entry', listedBy: deployManifestPath },
	];
	if (typeof deployManifest.emittedConfigModule === 'string' && deployManifest.emittedConfigModule.length > 0) {
		files.push({
			file: path.join(serverDir, deployManifest.emittedConfigModule),
			label: 'emitted config',
			listedBy: deployManifestPath,
		});
	}

	const routeListPath = path.join(serverDir, PRODUCTION_ROUTES_FILENAME);
	const routeList = requireJsonObject(bundle, routeListPath, 'route list');
	requireMatchingBuildId(resolvedRoot, buildId, deployManifestPath, routeListPath, routeList);
	if (!isProductionRouteList(routeList)) {
		throw new Error(
			`The production route list ${describe(resolvedRoot, routeListPath)} is invalid or unreadable. Run \`ecopages build\` again.`,
		);
	}
	files.push(
		...listServerModules(bundle, serverDir, buildId, deployManifestPath),
		...listAssetOutputs(bundle, serverDir, buildId, deployManifestPath),
	);
	for (const file of files) bundle.requireListed(file);
	for (const { file, label } of files) bundle.require(file, label);
}
