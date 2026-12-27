import { ECO_DOCUMENT_OWNER_ATTRIBUTE } from '@ecopages/core/client';
import { ECO_PERSIST_ATTRIBUTE } from '@ecopages/core/client';

/**
 * Shared types for the EcoPages transitions package
 * @module
 */

/**
 * Prefetch configuration options.
 */
export interface PrefetchConfig {
	/**
	 * Prefetching strategy:
	 * - 'viewport': Prefetch when a link enters the viewport
	 * - 'hover' and 'intent': Prefetch when a link is hovered or gets the focus, after the delay; `intent` is the
	 *   recommended default. Neither prefetches a link only because it is in the viewport: mark that link
	 *   `data-eco-prefetch="viewport"`.
	 * @default 'intent'
	 */
	strategy?: 'viewport' | 'hover' | 'intent';

	/**
	 * Hover intent delay in ms before triggering prefetch.
	 * @default 65
	 */
	delay?: number;

	/**
	 * Attribute to disable prefetch on specific links.
	 * @default 'data-eco-no-prefetch'
	 */
	noPrefetchAttribute?: string;

	/**
	 * Respect navigator.connection.saveData and slow connections.
	 * @default true
	 */
	respectDataSaver?: boolean;

	/**
	 * Warm the images a prefetched page marks as critical: `<img fetchpriority="high">` and
	 * `<link rel="preload" as="image">`, at most two per page, at low priority.
	 *
	 * @remarks
	 * On by default because the page author chose these images as the ones its first paint waits for, and
	 * the cap holds the cost to two low-priority requests per prefetched page. Set `false` when the
	 * `viewport` strategy or `data-eco-prefetch="eager"` links prefetch many pages at once and the bandwidth
	 * matters more than the paint. Data saver and slow connections turn it off like the page prefetch.
	 * @default true
	 */
	images?: boolean;
}

/**
 * Configuration options for the EcoRouter
 */
export interface EcoRouterOptions {
	/** Selector for links to intercept. @default 'a[href]' */
	linkSelector?: string;
	/**
	 * Document-level `<html>` attributes to sync from the incoming document during navigation.
	 * Attributes not listed here are preserved on the live document element so client-managed
	 * state such as theme classes or data attributes is not clobbered during swaps.
	 * @default ['lang', 'dir', 'data-eco-document-owner']
	 */
	documentElementAttributesToSync?: string[];
	/** Attribute to mark elements for DOM persistence. @default 'data-eco-persist' */
	persistAttribute?: string;
	/**
	 * Attribute that makes a link, a form or the form's submit button load as a full document instead of a client
	 * navigation. Only that element is checked, not its ancestors. @default 'data-eco-reload'
	 */
	reloadAttribute?: string;
	/** Whether to update browser history. @default true */
	updateHistory?: boolean;
	/**
	 * Scroll behavior after navigation:
	 * - 'top': Always scroll to top (default)
	 * - 'preserve': Keep current scroll position
	 * - 'auto': Scroll to top only when pathname changes
	 */
	scrollBehavior?: 'top' | 'preserve' | 'auto';
	/**
	 * Whether to use the View Transition API for animations.
	 * Falls back to instant swap if not supported.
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
	 * Whether to use smooth scrolling during navigation.
	 * If true, uses 'smooth' behavior. If false, uses 'instant' behavior.
	 * @default false
	 */
	smoothScroll?: boolean;
	/**
	 * Prefetch configuration. Set to false to disable prefetching entirely.
	 * @default { strategy: 'intent', delay: 65, noPrefetchAttribute: 'data-eco-no-prefetch', respectDataSaver: true, images: true }
	 */
	prefetch?: PrefetchConfig | false;
	/**
	 * Loads a URL as a full document, replacing the current page.
	 *
	 * @remarks
	 * Runs for every navigation the router hands back to the browser: cross-origin and
	 * static asset targets of `navigate()`, a `before-swap` listener calling `reload()`,
	 * a document owned by a runtime that cannot take over, and a failed fetch or swap.
	 * @default (href) => window.location.assign(href)
	 */
	reloadDocument?: (href: string) => void;
}

/** Default prefetch configuration */
const DEFAULT_PREFETCH_CONFIG: Required<PrefetchConfig> = {
	strategy: 'intent',
	delay: 65,
	noPrefetchAttribute: 'data-eco-no-prefetch',
	respectDataSaver: true,
	images: true,
};

/** Default document-level `<html>` attributes synchronized during navigation swaps. */
export const DEFAULT_DOCUMENT_ELEMENT_ATTRIBUTES_TO_SYNC = ['lang', 'dir', ECO_DOCUMENT_OWNER_ATTRIBUTE];

/** Default configuration options */
export const DEFAULT_OPTIONS: Required<EcoRouterOptions> = {
	linkSelector: 'a[href]',
	documentElementAttributesToSync: DEFAULT_DOCUMENT_ELEMENT_ATTRIBUTES_TO_SYNC,
	persistAttribute: ECO_PERSIST_ATTRIBUTE,
	reloadAttribute: 'data-eco-reload',
	updateHistory: true,
	scrollBehavior: 'top',
	viewTransitions: true,
	smoothScroll: false,
	prefetch: DEFAULT_PREFETCH_CONFIG,
	reloadDocument: (href) => window.location.assign(href),
};
