import { defineServeIntegration, type AssetDefinition, type ServeIntegration } from '@ecopages/core/integration';
import { MDX_PLUGIN_NAME } from './mdx.constants.ts';
import { MDXRenderer } from './mdx-renderer.ts';

export { MDXRenderer } from './mdx-renderer.ts';

/** Options of the MDX serve half. They must be JSON-serializable. */
export type MdxServeOptions = {
	/** @default ['.mdx'] */
	extensions?: string[];
	integrationDependencies?: AssetDefinition[];
};

/** The serve half of the standalone MDX Integration: its renderer. Compiling MDX stays in the build half. */
export function createServeIntegration(options: MdxServeOptions = {}): ServeIntegration {
	return defineServeIntegration({
		name: MDX_PLUGIN_NAME,
		extensions: options.extensions ?? ['.mdx'],
		renderer: (base) => new MDXRenderer(base),
		bundlesPageDependencies: false,
		acceptsParams: true,
		integrationDependencies: options.integrationDependencies ?? [],
	});
}
