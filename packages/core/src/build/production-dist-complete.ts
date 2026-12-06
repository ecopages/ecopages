import { assertStandalonePlatform } from '../deployment/standalone-manifest.ts';
import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import { CLIENT_OUTPUT_DIR } from '../utils/resolve-entry-file.ts';
import { ProductionBundle, type ListedFile } from '../deployment/production-bundle.ts';
import { isProductionRouteList, PRODUCTION_ROUTES_FILENAME } from './production-route-list.ts';
import { SERVER_MODULES_MANIFEST_FILENAME } from './server/server-modules-manifest.ts';
import { PRODUCTION_ASSET_LEDGER_FILENAME } from './production-asset-ledger.ts';

type JsonObjectReadResult =
	{ kind: 'valid'; value: Record<string, unknown> } | { kind: 'missing' } | { kind: 'invalid'; error: unknown };

function readJsonObject(bundle: ProductionBundle, filePath: string, label: string): JsonObjectReadResult {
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

function requireJsonObject(bundle: ProductionBundle, filePath: string, label: string): Record<string, unknown> {
	const result = readJsonObject(bundle, filePath, label);
	if (result.kind === 'valid') return result.value;
	if (result.kind === 'missing') {
		throw new Error(
			`The production ${label} ${bundle.describe(filePath)} is missing. Run \`ecopages build\` again.`,
		);
	}
	throw new Error(
		`The production ${label} ${bundle.describe(filePath)} is invalid or unreadable. Run \`ecopages build\` again.`,
		{ cause: result.error },
	);
}

function requireBuildId(bundle: ProductionBundle, filePath: string, payload: Record<string, unknown>): string {
	if (typeof payload.buildId !== 'string' || payload.buildId.length === 0) {
		throw new Error(`${bundle.describe(filePath)} is missing a build id. Run \`ecopages build\` again.`);
	}
	return payload.buildId;
}

function requireMatchingBuildId(
	bundle: ProductionBundle,
	buildId: string,
	deployManifestPath: string,
	filePath: string,
	payload: Record<string, unknown>,
): void {
	if (requireBuildId(bundle, filePath, payload) !== buildId) {
		throw new Error(
			`Production manifests disagree on the build id (${bundle.describe(deployManifestPath)} vs ${bundle.describe(filePath)}). Run \`ecopages build\` again.`,
		);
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
	bundle: ProductionBundle,
	serverDir: string,
	buildId: string,
	deployManifestPath: string,
): ListedFile[] {
	const serverModulesPath = path.join(serverDir, SERVER_MODULES_MANIFEST_FILENAME);
	const serverModules = requireJsonObject(bundle, serverModulesPath, 'server-modules map');
	requireMatchingBuildId(bundle, buildId, deployManifestPath, serverModulesPath, serverModules);
	const modules = serverModules.modules;
	if (!modules || typeof modules !== 'object' || Array.isArray(modules)) {
		throw new Error(
			`${bundle.describe(serverModulesPath)} is missing a modules map. Run \`ecopages build\` again.`,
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
	bundle: ProductionBundle,
	serverDir: string,
	buildId: string,
	deployManifestPath: string,
): ListedFile[] {
	const ledgerPath = path.join(serverDir, PRODUCTION_ASSET_LEDGER_FILENAME);
	const ledger = requireJsonObject(bundle, ledgerPath, 'asset ledger');
	requireMatchingBuildId(bundle, buildId, deployManifestPath, ledgerPath, ledger);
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
			(relativePath) => path.resolve(bundle.dir, relativePath),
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
 * of the bundle is followed through links only while they stay in it ({@link ProductionBundle}); the bundle's own
 * folder may be a link, as `dist -> releases/v1` is. Ledger outputs resolve from the bundle, never from the app root.
 * A standalone build is checked for the platform its native packages were built for first, and each package it
 * copied must be in its `node_modules`; their files are not hashed.
 */
export function assertProductionDistComplete(rootDir: string, distDir: string): void {
	const bundle = new ProductionBundle(distDir, rootDir);
	const { serverDir } = bundle;
	const deployManifestPath = bundle.manifestPath;
	const deployManifest = requireJsonObject(bundle, deployManifestPath, 'bundle manifest');
	const buildId = requireBuildId(bundle, deployManifestPath, deployManifest);
	const standalone = bundle.requireManifest().standalone;
	assertStandalonePlatform(standalone, bundle.describe(bundle.dir));

	if (typeof deployManifest.serverEntry !== 'string' || deployManifest.serverEntry.length === 0) {
		throw new Error(
			`${bundle.describe(deployManifestPath)} is missing a server entry. Run \`ecopages build\` again.`,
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
	requireMatchingBuildId(bundle, buildId, deployManifestPath, routeListPath, routeList);
	if (!isProductionRouteList(routeList)) {
		throw new Error(
			`The production route list ${bundle.describe(routeListPath)} is invalid or unreadable. Run \`ecopages build\` again.`,
		);
	}
	files.push(
		...listServerModules(bundle, serverDir, buildId, deployManifestPath),
		...listAssetOutputs(bundle, serverDir, buildId, deployManifestPath),
		...(standalone?.packages ?? []).map((pkg) => ({
			file: path.join(serverDir, 'node_modules', pkg.path, 'package.json'),
			label: `copied package ${pkg.name}@${pkg.version}`,
			listedBy: deployManifestPath,
		})),
	);
	for (const file of files) bundle.requireListed(file);
	for (const { file, label } of files) bundle.require(file, label);
}
