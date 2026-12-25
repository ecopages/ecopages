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

/** Options of the Solid Integration. They must be JSON-serializable. */
export type SolidOptions = {
	/**
	 * The file extensions Solid owns. In an app with another JSX Integration, give each its own, such as `.solid.tsx`.
	 *
	 * @default ['.tsx']
	 */
	extensions?: string[];
	integrationDependencies?: AssetDefinition[];
	/**
	 * Whether the browser hydrates each Page as a whole. With `false` a Page is HTML, and only Components with `island`
	 * hydrate.
	 *
	 * @default true
	 */
	hydratePages?: boolean;
};

/** The serve half of the Solid Integration: its renderer, and the script that records events until Solid hydrates. */
export function createServeIntegration(options: SolidOptions = {}): ServeIntegration {
	return defineServeIntegration({
		name: SOLID_PLUGIN_NAME,
		extensions: options.extensions ?? ['.tsx'],
		renderer: (base) => new SolidRenderer(base, { hydratesPage: () => options.hydratePages ?? true }),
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
