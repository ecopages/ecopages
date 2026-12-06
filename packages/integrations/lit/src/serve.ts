import { path } from '@ecopages/file-system/path';
import {
	AssetFactory,
	defineServeIntegration,
	type AssetDefinition,
	type ServeIntegration,
} from '@ecopages/core/integration';
import { ensureLitDomShim } from './dom-shim.ts';
import { createLitRenderer, LitRenderer } from './lit-renderer.ts';
import type { LitStaticRenderSession } from './lit-static-render-session.ts';
import { LIT_PLUGIN_NAME } from './lit.constants.ts';

export { LitRenderer } from './lit-renderer.ts';

/** Options of the Lit Integration. They must be JSON-serializable. */
export type LitOptions = {
	/** @default ['.lit.tsx'] */
	extensions?: string[];
	integrationDependencies?: AssetDefinition[];
};

/**
 * What the build half hands the serve half: the static-export render session, read when a Page renders.
 *
 * @remarks
 * A production start passes none, so every Lit Page renders in-process.
 */
export type LitBuildHooks = {
	getRenderSession(): LitStaticRenderSession | undefined;
};

const litHydrateSupportPath = path.fromFileUrl(import.meta.resolve('@ecopages/lit/hydrate-support'));

/**
 * The serve half of the Lit Integration: its renderer, the DOM shim and `@lit-labs/ssr`.
 *
 * @remarks
 * Lit is the custom-element server renderer, so it also evaluates the `ssr: true` scripts of Components whose
 * Integration has no preloader, such as a Lit element declared on a Kita Component. Its hydration support is a
 * module script of the app's browser graph, first in the head, so it shares the `lit` module the app's elements
 * load.
 */
export function createServeIntegration(options: LitOptions = {}, build?: LitBuildHooks): ServeIntegration {
	const Renderer = build ? createLitRenderer(build.getRenderSession) : LitRenderer;
	return defineServeIntegration({
		name: LIT_PLUGIN_NAME,
		extensions: options.extensions ?? ['.lit.tsx'],
		renderer: (base) => new Renderer(base),
		serverDom: {
			kind: 'repair',
			install(): void {
				ensureLitDomShim();
			},
		},
		ssrScriptPreload: 'own-and-foreign',
		bundlesPageDependencies: false,
		acceptsParams: true,
		integrationDependencies: [
			AssetFactory.createFileScript({
				position: 'head',
				filepath: litHydrateSupportPath,
				attributes: {
					type: 'module',
					'data-eco-script-id': 'lit-hydrate-support',
				},
			}),
			...(options.integrationDependencies ?? []),
		],
	});
}
