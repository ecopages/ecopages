/**
 * The options of the client router an Integration has built in, which `router` takes in its plugin options.
 *
 * @remarks
 * They are written into the page as JSON, so every value must survive it.
 */
export interface ClientRouterOptions {
	/**
	 * CSS selector for links to intercept
	 * @default 'a[href]'
	 */
	linkSelector?: string;

	/**
	 * Attribute that forces a full page reload when present on a link
	 * @default 'data-eco-reload'
	 */
	reloadAttribute?: string;

	/**
	 * Whether to use the View Transitions API for page animations.
	 * When enabled and supported, page transitions animate using CSS view-transition pseudo-elements.
	 * Falls back to instant swap if not supported by the browser.
	 *
	 * @remarks
	 * When enabled, injects `html { view-transition-name: none }` so the UA root
	 * group does not flash lighter on dark UIs. `startViewTransition` runs only when
	 * the current or incoming page has `data-view-transition` or `data-eco-transition` elements. Use
	 * `viewTransitions: false` to disable entirely.
	 * @default true
	 */
	viewTransitions?: boolean;

	/**
	 * Enable debug logging to console
	 * @default false
	 */
	debug?: boolean;

	/**
	 * Scroll behavior after navigation:
	 * - 'top': Always scroll to top (default)
	 * - 'preserve': Keep current scroll position
	 * - 'auto': Scroll to top only when pathname changes
	 */
	scrollBehavior?: 'top' | 'preserve' | 'auto';

	/**
	 * Whether to use smooth scrolling during navigation.
	 * If true, uses 'smooth' behavior. If false, uses 'instant' behavior.
	 * @default false
	 */
	smoothScroll?: boolean;

	/**
	 * Keep layouts mounted between navigations.
	 * When enabled, if consecutive pages share the same layout component,
	 * the layout stays mounted and only the page content re-renders.
	 * This preserves layout state including scroll positions.
	 * @default true
	 */
	persistLayouts?: boolean;

	/**
	 * Seconds a page that the server renders on every request, such as one with `cache: 'dynamic'`, may be shown again
	 * without asking the server.
	 *
	 * @remarks
	 * The page can show data up to this old. Every answer of a server function drops the kept pages; after a change made
	 * another way, such as your own `fetch`, call `clearNavigationHtmlCache()` from `@ecopages/core/client`. It also
	 * applies to a page with your own `Cache-Control: no-store`. Development always asks the server.
	 * @default 0
	 */
	keepDynamicPages?: number;
}

export const DEFAULT_CLIENT_ROUTER_OPTIONS: Required<ClientRouterOptions> = {
	linkSelector: 'a[href]',
	reloadAttribute: 'data-eco-reload',
	viewTransitions: true,
	debug: false,
	scrollBehavior: 'top',
	smoothScroll: false,
	persistLayouts: true,
	keepDynamicPages: 0,
};
