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

type AppConfig = IntegrationRuntimeContext['appConfig'];

/** The browser script that hydrates the roots of one framework. */
export type RootBootstrap = {
	importPath: string;
	/** The one that hot updates need, in development. */
	developmentImportPath: string;
	scriptId: string;
};

const rootFiles = new WeakMap<AppConfig, Set<string>>();

/** Whether a document this process prepared has the component of `file` as a root, so the browser hydrates it. */
export function isRootOfDocument(app: AppConfig, file: string): boolean {
	return rootFiles.get(app)?.has(requireAppRuntime(app).sourceKeys.toKey(file)) ?? false;
}

function getHmrManager(app: AppConfig) {
	const manager = app.appRuntime?.build?.hmr;
	return manager?.isEnabled() ? manager : undefined;
}

/** The assets of a document with roots whose components are in `files`: the bootstrap, and one module for each file. */
export async function createRootAssets(
	app: AppConfig,
	files: readonly string[],
	{ importPath, developmentImportPath, scriptId }: RootBootstrap,
): Promise<AssetDefinition[]> {
	if (files.length === 0) return [];
	const { sourceKeys } = requireAppRuntime(app);
	const hmr = getHmrManager(app);
	const keys = new Set(files.map((file) => sourceKeys.toKey(file)));
	rootFiles.set(app, new Set([...(rootFiles.get(app) ?? []), ...keys]));
	const sources = [...keys].map((key) => locateFileAssetSource(sourceKeys, key));
	if (hmr) await hmr.registerEntrypoints(sources.flatMap(({ filepath }) => (filepath ? [filepath] : [])));
	return [
		AssetFactory.createNodeModuleScript({
			position: 'head',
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
		}),
		...sources.map((source) => {
			const entryName = `${scriptId}-${contentHash(source.sourceKey, 16)}`;
			return AssetFactory.createFileScript({
				...source,
				name: entryName,
				position: 'head',
				excludeFromHtml: true,
				preload: true,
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
