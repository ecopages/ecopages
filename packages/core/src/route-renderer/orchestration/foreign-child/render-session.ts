import type { RouteDelivery } from '../streaming/route-delivery.ts';
import type { PageClientPlan } from '../ownership-graph/page-client-plan.ts';
import type { StaticComponentRender } from '../static-component-renders.ts';

/**
 * Mutable state for one route or view render.
 *
 * @remarks
 * Integration renderers are cached per Integration. This session keeps one
 * render's foreign-renderer cache from leaking into another render on the same
 * instance.
 */
export type RenderSession = {
	rendererCache: Map<string, unknown>;
	delivery?: RouteDelivery;
	/**
	 * The Components this render showed as static HTML, outside an Island Host, by Integration and file; present only
	 * while HMR runs, which reads them (`StaticComponentRenders`).
	 */
	staticRenders?: Map<string, StaticComponentRender>;
};

/** Renderer-owned state attached to an active Eco component render context. */
export type RouteRenderContextState = {
	pageClientPlan?: PageClientPlan;
	preparedGraphComponents?: ReadonlyMap<string, boolean>;
	session?: RenderSession;
};

/** Starts an empty render session, which collects its static Component renders when `recordsStaticRenders`. */
export function createRenderSession(recordsStaticRenders = false): RenderSession {
	return {
		rendererCache: new Map(),
		...(recordsStaticRenders ? { staticRenders: new Map() } : {}),
	};
}
