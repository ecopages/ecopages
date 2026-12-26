import { fileSystem } from '@ecopages/file-system';
import type { StylesheetKinds } from '@ecopages/core/integration';
import type { EcoBuildPlugin } from '@ecopages/core/integration/build';
import { attributeMdxComponentIdentity } from '@ecopages/core/build';
import { type CompileOptions, compile } from '@mdx-js/mdx';
import { recordMdxTransform, type RequestPipelineMetricsState } from '@ecopages/core/build';
import sourceMap from 'source-map';
import type { PluggableList } from 'unified';
import { VFile } from 'vfile';
import { createMdxExtensionFilter, resolveCompileFormat, resolveLoaderExtensions } from './mdx-utils.ts';
import { remarkBasePathLinks } from './remark-base-path-links.ts';

export interface CreateMdxLoaderPluginOptions {
	name: string;
	projectRoot: string;
	requestPipelineMetrics: RequestPipelineMetricsState;
	integrationName?: string;
	compilerOptions?: CompileOptions;
	extensions?: string[];
	defaultMdExtensions?: string[];
	includeSourceMap?: boolean;
	loader?: 'js' | 'jsx';
	/**
	 * The stylesheet kinds of the app, from `getStylesheetKinds(app)` in the Integration's `plugins(app)`.
	 *
	 * @remarks
	 * Without them only `.css` imports of a document are discovered.
	 */
	stylesheets?: StylesheetKinds;
	/**
	 * The app's normalized `basePath`, from `app.basePath` in the Integration's `plugins(app)`.
	 *
	 * @remarks
	 * Root-relative links and images in a document are put under it ({@link remarkBasePathLinks}).
	 */
	basePath?: string;
}

type MdxCompileCacheEntry = {
	source: string;
	contents: string;
	map?: unknown;
};

/**
 * Fingerprint of the options that change what a loader emits.
 *
 * @remarks
 * Compiler options hold remark and rehype plugins, which are functions; they enter by
 * name, so two loaders that differ only in an anonymous plugin's closure share a key.
 * Regular expressions enter by source, since `JSON.stringify` would drop them. The project root stays out, as
 * no plugin key may hold an absolute path.
 */
function createLoaderCacheKey(options: {
	basePath: string;
	compilerOptions: CompileOptions | undefined;
	extensions: string[];
	includeSourceMap: boolean;
	loader: 'js' | 'jsx';
}): string {
	return JSON.stringify(options, (_key, value: unknown) => {
		if (typeof value === 'function') {
			return `[function ${value.name || 'anonymous'}]`;
		}
		return value instanceof RegExp ? String(value) : value;
	});
}

/** The MDX loader of one Integration. */
export type MdxLoaderPlugin = EcoBuildPlugin & {
	/** The script `filePath` compiles to, from the cache the builds share. For a tool that asks what a document imports. */
	compile(filePath: string): Promise<string>;
};

/**
 * Creates an MDX loader that compiles each file once per source revision.
 *
 * @remarks
 * The loader owns its compile cache. Its compiler options never change, so the
 * cache is keyed by file path and an entry is reused while the source is
 * unchanged. Create one loader per integration and reuse it for server builds,
 * browser bundles and HMR rebuilds so they share compiles. A new loader, for
 * example after a config reload, starts with an empty cache.
 *
 * Only the MDX compile is cached. Component identity attribution runs on every
 * load, so changes to imported components apply without a recompile.
 */
export function createMdxLoaderPlugin(options: CreateMdxLoaderPluginOptions): MdxLoaderPlugin {
	const {
		name,
		projectRoot,
		integrationName = 'MDX',
		compilerOptions,
		extensions = resolveLoaderExtensions(compilerOptions, {
			defaultMdExtensions: options.defaultMdExtensions,
		}),
		includeSourceMap = true,
		loader = compilerOptions?.jsx ? 'jsx' : 'js',
		basePath = '',
	} = options;

	if (!projectRoot) {
		throw new Error(`[ecopages] Cannot create MDX loader plugin "${name}": projectRoot is required.`);
	}

	const filter = createMdxExtensionFilter(extensions, { allowQueryString: true });
	const compileCache = new Map<string, MdxCompileCacheEntry>();
	const remarkPlugins: PluggableList = [
		...(compilerOptions?.remarkPlugins ?? []),
		[remarkBasePathLinks, { basePath }],
	];

	const compileFile = async (filePath: string): Promise<MdxCompileCacheEntry> => {
		const source = await fileSystem.readFile(filePath);
		const cached = compileCache.get(filePath);
		if (cached?.source === source) return cached;
		const compiled = await compile(new VFile({ path: filePath, value: source }), {
			...compilerOptions,
			remarkPlugins,
			format: resolveCompileFormat(filePath, compilerOptions),
			SourceMapGenerator: sourceMap.SourceMapGenerator,
		});
		const entry = {
			source,
			contents: String(compiled.value),
			map: compiled.map ? { ...compiled.map, sourcesContent: [source] } : undefined,
		};
		compileCache.set(filePath, entry);
		return entry;
	};

	return {
		name,
		compile: async (filePath) => (await compileFile(filePath)).contents,
		cacheKey: createLoaderCacheKey({ basePath, compilerOptions, extensions, includeSourceMap, loader }),
		setup(build) {
			build.onLoad({ filter }, async (args) => {
				const filePath = args.path.includes('?') ? args.path.split('?')[0] : args.path;
				const cached = await compileFile(filePath);
				recordMdxTransform(options.requestPipelineMetrics);

				const transformed = attributeMdxComponentIdentity(
					cached.contents,
					filePath,
					integrationName,
					projectRoot,
					includeSourceMap ? cached.map : undefined,
					options.stylesheets,
				);

				return {
					contents: transformed.code,
					loader,
					map: includeSourceMap ? transformed.map : undefined,
				};
			});
		},
	};
}
