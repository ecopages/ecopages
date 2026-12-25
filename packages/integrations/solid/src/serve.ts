import {
	AssetFactory,
	defineServeIntegration,
	type AssetDefinition,
	type ServeIntegration,
} from '@ecopages/core/integration';
import { SolidRenderer } from './render/solid-renderer.ts';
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
};

/** The serve half of the Solid Integration: its renderer, and the script that records events until Solid hydrates. */
export function createServeIntegration(options: SolidOptions = {}): ServeIntegration {
	return defineServeIntegration({
		name: SOLID_PLUGIN_NAME,
		extensions: options.extensions ?? ['.tsx'],
		renderer: (base) => new SolidRenderer(base),
		bundlesPageDependencies: true,
		acceptsParams: true,
		integrationDependencies: [
			AssetFactory.createInlineScript({
				position: 'head',
				content: readHydrationScript(),
				name: 'ecopages-solid-hydration',
				attributes: { 'data-eco-persist': 'true' },
			}),
			...(options.integrationDependencies ?? []),
		],
	});
}
