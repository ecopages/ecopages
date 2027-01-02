import { path } from '@ecopages/file-system/path';
import type { EcoBuildPlugin } from '@ecopages/core/processor';
import {
	CONTENT_COMPONENT_VIRTUAL_MODULE_PATTERN,
	CONTENT_SERVER_VIRTUAL_MODULE_PATTERN,
	CONTENT_VIRTUAL_MODULE_PATTERN,
	parseCollectionSpecifier,
	type ParsedCollectionSpecifier,
} from './constants.ts';

export type { ParsedCollectionSpecifier };
export { parseCollectionSpecifier } from './constants.ts';

/** Resolves once the generated collection modules exist. */
export type EnsureCollectionsGenerated = () => Promise<void>;

/** Throws when a collection's entries cannot be rendered as components. */
export type AssertRenderable = (collectionName: string) => void;

/**
 * Resolves a collection specifier to its generated module path.
 *
 * @remarks
 * `/component` is the one variant that depends on the graph: the server graph backs it with the
 * server modules, and the Page Browser Graph backs it with the browser modules.
 */
export function resolveCollectionPath(
	specifier: string,
	collectionModules: Record<string, string>,
	collectionServerModules: Record<string, string>,
	collectionBrowserModules: Record<string, string> = {},
	graph: 'server' | 'browser' = 'server',
): string | null {
	const parsed = parseCollectionSpecifier(specifier);
	if (!parsed) {
		return null;
	}

	if (parsed.variant === 'component' && graph === 'browser') {
		return collectionBrowserModules[parsed.collectionName] ?? null;
	}

	if (parsed.variant === 'server' || parsed.variant === 'component') {
		return collectionServerModules[parsed.collectionName] ?? null;
	}

	return collectionModules[parsed.collectionName] ?? null;
}

function createContentResolvePlugin(
	collectionModules: Record<string, string>,
	collectionServerModules: Record<string, string>,
	collectionBrowserModules: Record<string, string>,
	ensureCollectionsGenerated: EnsureCollectionsGenerated | undefined,
	graph: 'server' | 'browser',
	assertRenderable: AssertRenderable | undefined,
): EcoBuildPlugin {
	return {
		name: 'ecopages:content',
		setup(build) {
			const resolveGeneratedModule = async (args: { path: string }) => {
				await ensureCollectionsGenerated?.();
				const parsed = parseCollectionSpecifier(args.path);
				if (parsed?.variant === 'server' || parsed?.variant === 'component') {
					assertRenderable?.(parsed.collectionName);
				}
				const modulePath = resolveCollectionPath(
					args.path,
					collectionModules,
					collectionServerModules,
					collectionBrowserModules,
					graph,
				);
				return modulePath ? { path: modulePath } : undefined;
			};

			build.onResolve({ filter: CONTENT_VIRTUAL_MODULE_PATTERN }, resolveGeneratedModule);
			if (graph === 'server') {
				build.onResolve({ filter: CONTENT_SERVER_VIRTUAL_MODULE_PATTERN }, resolveGeneratedModule);
			}
			build.onResolve({ filter: CONTENT_COMPONENT_VIRTUAL_MODULE_PATTERN }, resolveGeneratedModule);
		},
	};
}

/**
 * Creates the server graph resolver for collection virtual modules.
 *
 * @remarks
 * `/server` and `/component` resolve to the generated server module, which the server graph builds with every
 * entry's MDX, so a collection shares the graph's instance of each module it imports; production writes it to
 * `dist/server/`. Every resolve waits for `ensureCollectionsGenerated`, so a build that runs before the Processor's
 * `setup()` still finds the generated modules. The Page Browser Graph uses `createContentPluginBundler`, where the
 * content boundary rejects `/server` and `/component` resolves to the browser-safe loader.
 */
export function createContentPlugin(
	collectionModules: Record<string, string>,
	collectionServerModules: Record<string, string>,
	ensureCollectionsGenerated?: EnsureCollectionsGenerated,
	assertRenderable?: AssertRenderable,
): EcoBuildPlugin {
	return createContentResolvePlugin(
		collectionModules,
		collectionServerModules,
		{},
		ensureCollectionsGenerated,
		'server',
		assertRenderable,
	);
}

/**
 * Creates the Page Browser Graph resolver for collection virtual modules.
 *
 * @remarks
 * It resolves entries and `/component` modules to generated files on disk so
 * relative MDX imports inside those files resolve as filesystem paths. A
 * `\0` virtual module would leave those imports without a directory to resolve
 * from. `/server` resolution is omitted so
 * the content server-boundary plugin can reject any server artifact that
 * remains browser-reachable.
 */
export function createContentPluginBundler(
	collectionModules: Record<string, string>,
	collectionServerModules: Record<string, string>,
	collectionBrowserModules: Record<string, string> = {},
	ensureCollectionsGenerated?: EnsureCollectionsGenerated,
	assertRenderable?: AssertRenderable,
): EcoBuildPlugin {
	return createContentResolvePlugin(
		collectionModules,
		collectionServerModules,
		collectionBrowserModules,
		ensureCollectionsGenerated,
		'browser',
		assertRenderable,
	);
}

export function getCollectionCachePath(cacheDir: string, collectionName: string): string {
	return path.join(cacheDir, `${collectionName}.ts`);
}

export function getCollectionServerCachePath(cacheDir: string, collectionName: string): string {
	return path.join(cacheDir, `${collectionName}.server.ts`);
}

/** Returns the generated browser module path for one collection. */
export function getCollectionBrowserCachePath(cacheDir: string, collectionName: string): string {
	return path.join(cacheDir, `${collectionName}.browser.ts`);
}
