import type { BrowserImport } from '@ecopages/core/integration';
import type { renderToStream } from '@solidjs/web';
import { UNREADABLE_LAZY_PREFIX } from '../solid.constants.ts';

type AssetOptions = Pick<NonNullable<Parameters<typeof renderToStream>[1]>, 'manifest' | 'onHead'>;

/** What one hydrated render needs for the components of `lazy` in it. */
export type LazyModules = {
	/**
	 * The options of one render. Solid drops what a manifest rejects with and renders on, so `onError` gets it.
	 */
	options(onError: (error: unknown) => void): AssetOptions;
	/** The `modulepreload` links of the render so far, for after its root element. */
	links(): string;
};

function assertReadable(id: string): void {
	if (!id.startsWith(UNREADABLE_LAZY_PREFIX)) return;
	throw new Error(
		`[ecopages] ${id.slice(UNREADABLE_LAZY_PREFIX.length)} calls lazy() in a form @ecopages/solid cannot read, so the browser cannot load its module before it hydrates. Write lazy(() => import('./module')), and pick a named export with lazy(loader, { export: 'Name' }).`,
	);
}

const toAssets = ({ url, imports }: BrowserImport) => ({ js: [url, ...imports], css: [] });

/**
 * Answers Solid's asset manifest for the modules of `lazy`.
 *
 * @param options.preload - Whether the document loads them with the page. An Island with a trigger does not.
 */
export function createLazyModules(
	resolve: (id: string) => BrowserImport | Promise<BrowserImport>,
	{ preload }: { preload: boolean },
): LazyModules {
	let links = '';
	return {
		options: (onError) => ({
			manifest: (id: string) => {
				assertReadable(id);
				const resolved = resolve(id);
				if (!(resolved instanceof Promise)) return toAssets(resolved);
				return resolved.then(toAssets, (error: unknown) => {
					onError(error);
					throw error;
				});
			},
			...(preload && { onHead: (head: string) => (links = head) }),
		}),
		links: () => links,
	};
}
