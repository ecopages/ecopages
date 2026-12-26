/**
 * The packages and script ids React's static browser bootstraps are built from, in one place.
 *
 * @remarks
 * The bootstraps import React and their lifecycle by package name, the development vendor graph builds them up
 * front, and the client-graph boundary keeps their imports in every client graph.
 */
import type { ReactRouterAdapter } from '../contracts/router-adapter.ts';

export const REACT_PACKAGE = 'react';
export const REACT_DOM_CLIENT_PACKAGE = 'react-dom/client';
export const PAGE_LAYOUT_NORMALIZATION_PACKAGE = '@ecopages/core/client';
export const LAYOUT_COMPOSE_PACKAGE = '@ecopages/react/layout-compose';
export const PAGE_RUNTIME_PACKAGE = '@ecopages/react/page-runtime';
export const PAGE_BOOTSTRAP_PACKAGE = '@ecopages/react/page-bootstrap';
export const ISLAND_BOOTSTRAP_PACKAGE = '@ecopages/react/island-bootstrap';
export const LATE_ISLAND_BOOTSTRAP_PACKAGE = '@ecopages/react/late-island-bootstrap';
export const FOREIGN_BOUNDARY_PACKAGE = '@ecopages/react/foreign-boundary';
/** The development script that gives each React Page its HMR handler; production links none. */
export const PAGE_HMR_SETUP_PACKAGE = '@ecopages/react/page-hmr-setup';

/** The development script that gives React Island Hosts their HMR handlers; production links none. */
export const ISLAND_HMR_SETUP_PACKAGE = '@ecopages/react/island-hmr-setup';

/** The script id of the one Page bootstrap tag, the same on every Page. */
export const PAGE_BOOTSTRAP_SCRIPT_ID = 'ecopages-react-page';
/** The script id of the one island bootstrap tag, the same on every Page. */
export const ISLAND_BOOTSTRAP_SCRIPT_ID = 'ecopages-react-island-bootstrap';

/** The script id of the one bootstrap tag of Islands with a trigger, the same on every Page. */
export const LATE_ISLAND_BOOTSTRAP_SCRIPT_ID = 'ecopages-react-late-island-bootstrap';

/** What the server stamps on a React Island Host, beside the attributes every Integration stamps. */
export const ISLAND_MODULE_ATTRIBUTE = 'data-eco-island-module';
/**
 * What an Island Host with a trigger has in place of {@link ISLAND_MODULE_ATTRIBUTE} until it fires, so nothing
 * preloads, imports or updates its module before.
 */
export const LATE_ISLAND_MODULE_ATTRIBUTE = 'data-eco-late-island-module';
/** The trigger of the host as JSON. */
export const LATE_ISLAND_TRIGGER_ATTRIBUTE = 'data-eco-late-island-trigger';
export const ISLAND_COMPONENT_REF_ATTRIBUTE = 'data-eco-component-ref';

export const ECO_HYDRATED_ATTRIBUTE = 'data-eco-hydrated';

/** React, React DOM and the JSX runtimes compiled React modules import. */
const REACT_RUNTIME_PACKAGES = [
	REACT_PACKAGE,
	'react/jsx-runtime',
	'react/jsx-dev-runtime',
	'react-dom',
	REACT_DOM_CLIENT_PACKAGE,
] as const;

/** Every package the browser loads for React: the bootstraps, what Page modules import, and the router's bootstrap. */
export function getReactBrowserPackages(routerAdapter?: ReactRouterAdapter): string[] {
	return [
		...REACT_RUNTIME_PACKAGES,
		PAGE_BOOTSTRAP_PACKAGE,
		PAGE_RUNTIME_PACKAGE,
		PAGE_HMR_SETUP_PACKAGE,
		ISLAND_BOOTSTRAP_PACKAGE,
		LATE_ISLAND_BOOTSTRAP_PACKAGE,
		ISLAND_HMR_SETUP_PACKAGE,
		FOREIGN_BOUNDARY_PACKAGE,
		LAYOUT_COMPOSE_PACKAGE,
		PAGE_LAYOUT_NORMALIZATION_PACKAGE,
		...(routerAdapter ? [routerAdapter.bootstrap] : []),
	];
}
