import {
	APP_BROWSER_CLIENT_BUNDLE_ID,
	AssetFactory,
	contentHash,
	isProductionRuntime,
	locateFileAssetSource,
	requireAppRuntime,
	type AssetDefinition,
	type IntegrationRuntimeContext,
} from '@ecopages/core/integration';
import { LATE_ROOT_MODULE_ATTRIBUTE, ROOT_MODULE_ATTRIBUTE } from './root-element.ts';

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
};

/** The component in `file` as a root, and whether it waits for a trigger. */
export type RootSource = { file: string; isLate?: boolean };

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
	{ hmr, attribute }: { hmr: boolean; attribute: string },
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
			'data-eco-rerun': 'true',
			'data-eco-script-id': scriptId,
			'data-eco-persist': 'true',
		},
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
		...sources.map((source) => {
			const entryName = `${bootstraps.direct.scriptId}-${contentHash(source.sourceKey, 16)}`;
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
				...(hmr
					? { hmrRole: 'page' as const }
					: { groupedBundle: { id: APP_BROWSER_CLIENT_BUNDLE_ID, entryName } }),
				bundleOptions: {
					naming: `${entryName}.[ext]`,
					...(isProductionRuntime() && { minify: true, treeshaking: true }),
				},
				attributes: { type: 'module' },
			});
		}),
	];
}

/**
 * The URL of the browser module {@link createRootAssets} made for `file`.
 *
 * @returns `undefined` in production when no Page or island of the app has it as a root. The dev server has a URL for
 * every file.
 */
export async function resolveRootModuleUrl(app: AppConfig, file: string): Promise<string | undefined> {
	const { sourceKeys, processedAssets } = requireAppRuntime(app);
	const hmr = getHmrManager(app);
	if (hmr) return hmr.registerEntrypoint(sourceKeys.resolve(file));
	return processedAssets.lookupEntrySource(sourceKeys.toKey(file))?.srcUrl;
}
