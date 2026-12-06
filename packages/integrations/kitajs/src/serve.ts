import { defineServeIntegration, type AssetDefinition, type ServeIntegration } from '@ecopages/core/integration';
import { KitaRenderer } from './kitajs-renderer.ts';
import { KITAJS_PLUGIN_NAME } from './kitajs.constants.ts';

export { KitaRenderer } from './kitajs-renderer.ts';

/** Options of the Kita.js Integration. They must be JSON-serializable. */
export type KitajsOptions = {
	/** @default ['.kita.tsx'] */
	extensions?: string[];
	integrationDependencies?: AssetDefinition[];
};

/** The serve half of the Kita.js Integration: its renderer. */
export function createServeIntegration(options: KitajsOptions = {}): ServeIntegration {
	return defineServeIntegration({
		name: KITAJS_PLUGIN_NAME,
		extensions: options.extensions ?? ['.kita.tsx'],
		renderer: (base) => new KitaRenderer(base),
		bundlesPageDependencies: false,
		acceptsParams: true,
		integrationDependencies: options.integrationDependencies ?? [],
	});
}
