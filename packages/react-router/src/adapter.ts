/**
 * Router adapter for React integration.
 * @module
 */

import type { ReactRouterAdapter } from '@ecopages/react/router-adapter';
import type { EcoRouterOptions } from './types.ts';

/**
 * Creates a ReactRouterAdapter for EcoPages React Router.
 * Use this with the React plugin to enable SPA navigation.
 *
 * @param options - Router configuration options, written into the page data as JSON for the bootstrap to read
 * @example
 * ```ts
 * import { reactPlugin } from '@ecopages/react';
 * import { ecoRouter } from '@ecopages/react-router';
 *
 * export default {
 *   integrations: [reactPlugin({ router: ecoRouter() })],
 * };
 * ```
 *
 * @example
 * ```ts
 * // Disable view transitions
 * reactPlugin({ router: ecoRouter({ viewTransitions: false }) })
 * ```
 */
export function ecoRouter(options?: EcoRouterOptions): ReactRouterAdapter<EcoRouterOptions> {
	return {
		name: 'eco-router',
		bootstrap: '@ecopages/react-router/page-bootstrap',
		options,
	};
}
