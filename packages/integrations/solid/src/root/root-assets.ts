import {
	APP_BROWSER_CLIENT_BUNDLE_ID,
	AssetFactory,
	type BrowserImport,
	contentHash,
	isProductionRuntime,
	locateFileAssetSource,
	requireAppRuntime,
	type AssetDefinition,
	type IntegrationRuntimeContext,
} from '@ecopages/core/integration';
import { LATE_ROOT_MODULE_ATTRIBUTE, ROOT_MODULE_ATTRIBUTE, ROUTER_ATTRIBUTE } from './root-element.ts';

type AppConfig = IntegrationRuntimeContext['appConfig'];

/** A browser script that hydrates roots of one framework. */
export type RootBootstrap = {
	importPath: string;
	/** The one that hot updates need, in development. */
	developmentImportPath: string;
	scriptId: string;
};

export type RootBootstraps = {
	/** For the roots that hydrate with the page. */
	direct: RootBootstrap;
	/** For the roots that wait for a trigger. */
	late: RootBootstrap;
	/** For the Pages a client router runs. */
	router?: RootBootstrap;
};

/** The component in `file` as a root, whether it waits for a trigger, and whether a client router runs it. */
export type RootSource = { file: string; isLate?: boolean; isRouted?: boolean };

const rootFiles = new WeakMap<AppConfig, Set<string>>();

/** Whether a document this process prepared has the component of `file` as a root, so the browser hydrates it. */
export function isRootOfDocument(app: AppConfig, file: string): boolean {
	return rootFiles.get(app)?.has(requireAppRuntime(app).sourceKeys.toKey(file)) ?? false;
}

function getHmrManager(app: AppConfig) {
	const manager = app.appRuntime?.build?.hmr;
	return manager?.isEnabled() ? manager : undefined;
}

function createBootstrapScript(
	{ importPath, developmentImportPath, scriptId }: RootBootstrap,
	{ hmr, attribute, reruns = true }: { hmr: boolean; attribute: string; reruns?: boolean },
): AssetDefinition {
	return AssetFactory.createNodeModuleScript({
		position: 'head',
		requiredElementAttribute: attribute,
		importPath: hmr ? developmentImportPath : importPath,
		name: scriptId,
		bundle: true,
		packageRole: 'keep-separate',
		attributes: {
			type: 'module',
			defer: '',
			...(reruns && { 'data-eco-rerun': 'true' }),
			'data-eco-script-id': scriptId,
			'data-eco-persist': 'true',
		},
	});
}

/**
 * Creates a browser module entry asset for `file` without attaching root bootstraps.
 *
 * @remarks
 * Uses `hmrRole: 'page'` in development and joins `APP_BROWSER_CLIENT_BUNDLE_ID` in production builds.
 */
export function createModuleEntryAsset(app: AppConfig, file: string, scriptId: string): AssetDefinition {
	const { sourceKeys } = requireAppRuntime(app);
	const hmr = getHmrManager(app);
	const source = locateFileAssetSource(sourceKeys, sourceKeys.toKey(file));
	const entryName = `${scriptId}-${contentHash(source.sourceKey, 16)}`;
	return AssetFactory.createFileScript({
		...source,
		name: entryName,
		position: 'head',
		excludeFromHtml: true,
		preload: true,
		requiredElementAttribute: ROOT_MODULE_ATTRIBUTE,
		requiredElementNamesUrl: true,
		packageRole: 'keep-separate',
		bundle: true,
		...(hmr ? { hmrRole: 'page' as const } : { groupedBundle: { id: APP_BROWSER_CLIENT_BUNDLE_ID, entryName } }),
		bundleOptions: {
			naming: `${entryName}.[ext]`,
			...(isProductionRuntime() && { minify: true, treeshaking: true }),
		},
		attributes: { type: 'module' },
	});
}

/**
 * The assets of a document with `roots`: the bootstraps they need, and one module for each file.
 *
 * @remarks
 * Core links a bootstrap, and preloads a module, only where the HTML has a root that needs it. A declared Island can
 * render inside another root, or wait for its trigger.
 *
 * The late bootstrap comes first, also when no root of `roots` waits. Module scripts run in document order, and Solid
 * stops recording clicks once the direct roots are hydrated, so it has to bind before that. Core merges the lists of a
 * document and keeps the first place of each script. A streamed Page links every listed bootstrap whose attribute late
 * content may bring, so the direct one is listed only for a root that hydrates with the page: it loads Solid.
 */
export async function createRootAssets(
	app: AppConfig,
	roots: readonly RootSource[],
	bootstraps: RootBootstraps,
): Promise<AssetDefinition[]> {
	if (roots.length === 0) return [];
	const { sourceKeys } = requireAppRuntime(app);
	const hmr = getHmrManager(app);
	const keys = new Set(roots.map(({ file }) => sourceKeys.toKey(file)));
	const known = rootFiles.get(app) ?? new Set();
	for (const key of keys) known.add(key);
	rootFiles.set(app, known);
	const sources = [...keys].map((key) => locateFileAssetSource(sourceKeys, key));
	if (hmr) await hmr.registerEntrypoints(sources.flatMap(({ filepath }) => (filepath ? [filepath] : [])));
	return [
		createBootstrapScript(bootstraps.late, { hmr: Boolean(hmr), attribute: LATE_ROOT_MODULE_ATTRIBUTE }),
		...(roots.some(({ isLate }) => !isLate)
			? [createBootstrapScript(bootstraps.direct, { hmr: Boolean(hmr), attribute: ROOT_MODULE_ATTRIBUTE })]
			: []),
		...(bootstraps.router && roots.some(({ isRouted }) => isRouted)
			? [
					createBootstrapScript(bootstraps.router, {
						hmr: Boolean(hmr),
						attribute: ROUTER_ATTRIBUTE,
						reruns: false,
					}),
				]
			: []),
		...sources.map(({ sourceKey }) => createModuleEntryAsset(app, sourceKey, bootstraps.direct.scriptId)),
	];
}

/**
 * The browser module entry {@link createModuleEntryAsset} or {@link createRootAssets} produced for `file`, with its
 * static preload imports in production.
 *
 * @returns `undefined` in production when no Page, island, or collection entry of the app built `file`. The dev server
 * has a URL for every file.
 */
export async function resolveModuleEntryImport(app: AppConfig, file: string): Promise<BrowserImport | undefined> {
	const { sourceKeys, processedAssets } = requireAppRuntime(app);
	const hmr = getHmrManager(app);
	if (hmr) return { url: await hmr.registerEntrypoint(sourceKeys.resolve(file)), imports: [] };
	const recorded = processedAssets.lookupEntrySource(sourceKeys.toKey(file));
	return recorded?.srcUrl ? { url: recorded.srcUrl, imports: recorded.preloadImports ?? [] } : undefined;
}

/**
 * The URL of the browser module {@link createRootAssets} made for `file`.
 *
 * @returns `undefined` in production when no Page or island of the app has it as a root. The dev server has a URL for
 * every file.
 */
export async function resolveRootModuleUrl(app: AppConfig, file: string): Promise<string | undefined> {
	return (await resolveModuleEntryImport(app, file))?.url;
}
