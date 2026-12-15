import {
	AssetFactory,
	defineServeIntegration,
	type AssetDefinition,
	type ServeIntegration,
} from '@ecopages/core/integration';
import type { JsxRenderable } from '@ecopages/jsx';
import type { SERVER_RENDERED_HOST_ATTRIBUTE } from '@ecopages/radiant/server/radiant-element-ssr';
import { ECOPAGES_JSX_PLUGIN_NAME } from './ecopages-jsx.constants.ts';
import { installRadiantServerDom } from './ecopages-jsx-radiant-light-dom.ts';
import { createEcopagesJsxRenderer } from './ecopages-jsx-renderer.ts';
import type { EjsxHmrOwnershipRecorder } from './ecopages-jsx.types.ts';
import { RADIANT_INSTALL_HYDRATOR_FILEPATH } from './resolve-radiant-install-hydrator.ts';

export { createEcopagesJsxRenderer, EcopagesJsxRenderer } from './ecopages-jsx-renderer.ts';

/** Options of the Ecopages JSX serve half, resolved by the build half. They must be JSON-serializable. */
export type EcopagesJsxServeOptions = {
	/** Every extension the Integration renders, MDX extensions included. @default ['.tsx'] */
	extensions?: string[];
	/** The extensions whose Pages are MDX. @default ['.mdx'] */
	mdxExtensions?: string[];
	/** Whether Radiant custom elements render on the server. @default true */
	radiant?: boolean;
	integrationDependencies?: AssetDefinition[];
};

/** What the build half hands the serve half. A production start passes none. */
export type EcopagesJsxBuildHooks = {
	hmrOwnership: EjsxHmrOwnershipRecorder;
};

const RADIANT_HYDRATOR_SCRIPT_ID = 'ecopages-jsx-radiant-hydrator';

/** @remarks Importing Radiant's marker as a value would install its server DOM before Integration setup. */
const RADIANT_SSR_MARKER: typeof SERVER_RENDERED_HOST_ATTRIBUTE = 'data-radiant-ssr';

/**
 * The serve half of the Ecopages JSX Integration: the renderer, the Radiant SSR policy and server DOM, and the
 * MDX Page normalization. Compiling MDX stays in the build half.
 *
 * @remarks
 * Radiant SSR preloads the `ssr: true` scripts of Ecopages JSX Components; without Radiant there is no preloader.
 */
export function createServeIntegration(
	options: EcopagesJsxServeOptions = {},
	build?: EcopagesJsxBuildHooks,
): ServeIntegration<JsxRenderable> {
	const radiant = options.radiant ?? true;
	const Renderer = createEcopagesJsxRenderer({
		mdxExtensions: options.mdxExtensions ?? ['.mdx'],
		radiantSsrEnabled: radiant,
		hmrOwnership: build?.hmrOwnership,
	});
	return defineServeIntegration<JsxRenderable>({
		name: ECOPAGES_JSX_PLUGIN_NAME,
		extensions: options.extensions ?? ['.tsx'],
		renderer: (base) => new Renderer(base),
		serverDom: radiant ? { kind: 'complete', install: installRadiantServerDom } : undefined,
		ssrScriptPreload: radiant ? 'own' : undefined,
		bundlesPageDependencies: true,
		acceptsParams: true,
		integrationDependencies: [
			...(radiant
				? [
						AssetFactory.createNodeModuleScript({
							position: 'head',
							requiredElementAttribute: RADIANT_SSR_MARKER,
							importPath: RADIANT_INSTALL_HYDRATOR_FILEPATH,
							bundle: true,
							attributes: {
								type: 'module',
								'data-eco-script-id': RADIANT_HYDRATOR_SCRIPT_ID,
							},
						}),
					]
				: []),
			...(options.integrationDependencies ?? []),
		],
	});
}
