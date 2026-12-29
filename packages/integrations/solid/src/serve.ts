import type { ClientRouterOptions } from '@ecopages/core/client';
import {
	AssetFactory,
	defineServeIntegration,
	type AssetDefinition,
	type ServeIntegration,
} from '@ecopages/core/integration';
import { SolidRenderer } from './render/solid-renderer.ts';
import { ROOT_KIND_ATTRIBUTE } from './root/root-element.ts';
import { SOLID_PLUGIN_NAME } from './solid.constants.ts';
import { readHydrationScript } from './solid-internals/hydration-script.ts';

export { SolidRenderer } from './render/solid-renderer.ts';

/** Options of the Solid serve half, resolved by the build half. They must be JSON-serializable. */
export type SolidServeOptions = {
	/**
	 * Every file extension Solid owns, MDX extensions included. In an app with another JSX Integration, give each its
	 * own, such as `.solid.tsx`.
	 *
	 * @default ['.tsx']
	 */
	extensions?: string[];
	/** The extensions whose Pages are MDX, when MDX is enabled on `solidPlugin({ mdx })`. */
	mdxExtensions?: string[];
	integrationDependencies?: AssetDefinition[];
	/**
	 * Whether the browser hydrates each Page as a whole. With `false` a Page is HTML, and only Components with `island`
	 * hydrate.
	 *
	 * @default true
	 */
	hydratePages?: boolean;
	/** The options of the client router that runs the Pages. Without them each link loads a document. */
	router?: ClientRouterOptions;
};

/** The serve half of the Solid Integration: its renderer, and the script that records events until Solid hydrates. */
export function createServeIntegration(options: SolidServeOptions = {}): ServeIntegration {
	return defineServeIntegration({
		name: SOLID_PLUGIN_NAME,
		extensions: options.extensions ?? ['.tsx'],
		renderer: (base) =>
			new SolidRenderer(base, {
				hydratePages: options.hydratePages ?? true,
				mdxExtensions: options.mdxExtensions ?? [],
				...(options.router && { router: options.router }),
			}),
		bundlesPageDependencies: true,
		acceptsParams: true,
		integrationDependencies: [
			AssetFactory.createInlineScript({
				position: 'head',
				content: readHydrationScript(),
				requiredElementAttribute: ROOT_KIND_ATTRIBUTE,
				name: 'ecopages-solid-hydration',
				attributes: { 'data-eco-persist': 'true' },
			}),
			...(options.integrationDependencies ?? []),
		],
	});
}
