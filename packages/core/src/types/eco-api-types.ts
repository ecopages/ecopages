/**
 * Type definitions for the eco namespace API
 * @module
 */

import type {
	ComponentIsland,
	DependencyLazyTrigger,
	EcoComponent,
	EcoComponentDependencies,
	EcoHtmlComponent,
	EcoPageLayouts,
	EcoPagesElement,
	EcoPageComponent,
	GetMetadata,
	GetPaths,
	GetProps,
	GetRequestProps,
	HtmlTemplateProps,
	LayoutBuildContext,
	LayoutProps,
	LayoutRequestContext,
	PagePropsFor,
	PageDependenciesInput,
	DynamicPageDependenciesInput,
	StaticCacheStrategyInput,
} from './contracts.ts';
import type { ListLocals, PageMiddlewareEntry } from './middleware-types.ts';
import type { ComponentIdentity } from './component-identity.ts';
import type { GeneratedFile, GeneratedFileOptions } from './generated-file.ts';

export type {
	EcoPageComponent,
	FileOwnedDependencyContribution,
	GetPageDependencies,
	GetPageDependenciesContext,
	PageDependenciesInput,
	PageDependenciesResult,
	PagePropsFor,
} from './contracts.ts';

/**
 * Extracts the props type from one eco component.
 */
export type PropsOf<TComponent extends EcoComponent> = TComponent extends EcoComponent<infer P, any> ? P : never;

/**
 * Extracts the render result type from one eco component.
 */
export type ResultOf<TComponent extends EcoComponent> =
	CallableComponentOf<TComponent> extends (props: any, ...args: any[]) => infer R ? R : never;

/**
 * Narrows an eco component to its callable function signature.
 *
 * This is useful for helper modules such as `EcoEmbed` that invoke a component
 * directly and need to exclude the non-callable metadata shape from the public
 * type surface.
 */
export type CallableComponentOf<TComponent extends EcoComponent> = Extract<
	TComponent,
	(props: any, ...args: any[]) => any
>;

/**
 * Extracts the declared `children` type from one eco component when present.
 */
export type ChildrenOf<TComponent extends EcoComponent> =
	PropsOf<TComponent> extends { children?: infer T }
		? T
		: PropsOf<TComponent> extends { children: infer T }
			? T
			: never;

/**
 * Extracts the props accepted by `eco.embed()` before optional `children`
 * injection.
 *
 * When the target component already declares `children`, callers pass the rest
 * of the props bag here and provide `children` as the third `eco.embed()`
 * argument or the `EcoEmbed` wrapper children slot.
 */
export type EmbedPropsOf<TComponent extends EcoComponent> = 'children' extends keyof PropsOf<TComponent>
	? Omit<PropsOf<TComponent>, 'children'>
	: PropsOf<TComponent>;

/**
 * Props accepted by integration-owned `EcoEmbed` adapters.
 *
 * The `component` field is narrowed to the callable portion of the target eco
 * component so JSX wrappers can invoke `eco.embed()` without repeating local
 * callable-component extraction logic.
 */
export type EcoEmbedProps<TComponent extends EcoComponent> = {
	component: CallableComponentOf<TComponent>;
	props: EmbedPropsOf<TComponent>;
	children?: unknown;
};

/**
 * Lazy trigger options map directly to scripts-injector attributes.
 * Only one trigger type can be active at a time.
 */
export type LazyTrigger = DependencyLazyTrigger;

/**
 * Options for creating a component with eco.component()
 * @template P - The props type for the component
 * @template E - The element/return type (defaults to EcoPagesElement for Kita, use ReactNode for React)
 */
export interface ComponentOptions<P, E = EcoPagesElement> {
	/** Bound by the component identity attribution transform. */
	identity?: ComponentIdentity;
	integration?: string;
	dependencies?: EcoComponentDependencies;
	render: (props: P) => E | Promise<E>;
}

/** Options for `eco.component()`. */
export interface EcoComponentOptions<P, E = EcoPagesElement> extends ComponentOptions<P, E> {
	/**
	 * Runs the Component in the browser also where its surroundings do not: on a React Page that does not hydrate.
	 *
	 * @remarks
	 * `true` hydrates it with the page. A trigger waits, with its code, until the browser is idle (`on:idle`), the
	 * Component is near the viewport (`on:visible`) or the visitor uses it (`on:interaction`, one or more event names).
	 * The HTML is the same either way. A click that comes too early is kept and replayed, with or without a trigger.
	 * Solid keeps a submit too; React does so only for a Component with a trigger, once the script that binds the
	 * trigger has run.
	 *
	 * On a Page that hydrates as a whole the option changes nothing, since the Component hydrates with the Page. Its
	 * props travel as JSON, so they hold no functions, and it takes no children and renders one root element.
	 *
	 * Only React and Solid Components have it; one of another Integration that sets it fails to render.
	 */
	island?: ComponentIsland;
}

export type HtmlOptions<E = EcoPagesElement> = ComponentOptions<HtmlTemplateProps<E>, E>;

/**
 * Options for `eco.layout()`.
 *
 * @remarks
 * `P` adds props to `LayoutProps`. Extra props must be optional for the layout to be accepted by
 * `eco.page({ layout })`, which passes only `LayoutProps` and the entry's props factory output.
 *
 * A Layout that wraps Pages of several Integrations types its `children` more widely than its own element type, as
 * `LayoutProps<unknown>` does.
 */
export type LayoutOptions<E = EcoPagesElement, P extends LayoutProps<unknown> = LayoutProps<E>> = ComponentOptions<
	P,
	E
>;

/**
 * Base options shared by all page variants
 */
export interface PageOptionsBase<T, E = EcoPagesElement> {
	/** Bound by the component identity attribution transform. */
	identity?: ComponentIdentity;
	integration?: string;

	/**
	 * Sends the Page as a shell, then its late content as it settles.
	 *
	 * @remarks
	 * Only a Dynamic Page, or a view a full `ctx.render()` answers, can stream; on any other Page it is an error.
	 */
	stream?: boolean;

	/**
	 * Lists the Params a dynamic route (e.g. `[slug].tsx`) is known for at build time, as `[{ params }]`.
	 *
	 * @remarks
	 * The Cache Strategy decides what the build does with each entry: `'static'` and `{ revalidate }` Pages render
	 * and write HTML for it, `'dynamic'` Pages plan a Page Browser Graph for it.
	 */
	paths?: GetPaths;

	/**
	 * Generate page metadata (title, description, etc.).
	 *
	 * @remarks
	 * Props come from `props`. Props passed into the render are overlaid
	 * and win when both set the same key. `metadata` sees the merged props.
	 */
	metadata?: GetMetadata<T>;

	/**
	 * Renders the Page from what `props` returned, with the route's Params and Query.
	 *
	 * @remarks
	 * It receives no `locals`: a Dynamic Page reads them in `props` and returns what `render` needs.
	 */
	render: (props: PagePropsFor<T>) => E | Promise<E>;
}

/**
 * Options of a Static or revalidating Page. No request exists when its `props` hook runs, so the hook receives the
 * build context and the Page takes no middleware.
 */
export interface StaticPageOptions<T, E = EcoPagesElement> extends PageOptionsBase<T, E> {
	/**
	 * Cache configuration for ISR (Incremental Static Regeneration).
	 * - `'static'`: Reuse until the next deploy (default); HTML is revalidated with ETag
	 * - `{ revalidate: number, tags?: string[] }`: Cache with time-based revalidation
	 * - A function of `{ props, params, query }` that returns either of the above, evaluated on every render, so a
	 *   dynamic route tags each page by its Params: ``({ params }) => ({ revalidate: 3600, tags: [`product:${params.slug}`] })``
	 */
	cache?: StaticCacheStrategyInput<T>;
	middleware?: undefined;
	/**
	 * The layout tiers that wrap the Page, outer to inner.
	 *
	 * @remarks
	 * An entry's `props` factory receives the Params and no `locals`: no request exists when a Static or revalidating
	 * Page renders.
	 */
	layout?: EcoPageLayouts<E, LayoutBuildContext>;
	/**
	 * Returns the page's props object. Props are passed to both render() and metadata().
	 *
	 * @remarks
	 * Receives each Params entry of `paths` at build, and the Params of the page again when a revalidating Page
	 * regenerates.
	 */
	props?: GetProps<T>;
	/**
	 * Declares browser dependencies for the page, or resolves them per render after `props` are available.
	 */
	dependencies?: PageDependenciesInput<T>;
}

/**
 * Options of a Dynamic Page, rendered on every request.
 *
 * @typeParam TLocals - The Locals its `props` hook reads. Without a `middleware` list it has no keys.
 */
export interface DynamicPageOptions<T, E = EcoPagesElement, TLocals = {}> extends PageOptionsBase<T, E> {
	/**
	 * No caching: render on every request. Middleware requires it, since caching would bypass middleware effects.
	 */
	cache: 'dynamic';
	/**
	 * The layout tiers that wrap the Page, outer to inner.
	 *
	 * @remarks
	 * An entry's `props` factory runs on the server for each request and reads the same `locals` as the `props`
	 * hook. What it returns reaches the browser for hydration.
	 */
	layout?: EcoPageLayouts<E, LayoutRequestContext<TLocals>>;
	/**
	 * Request-time middleware for file-based routes.
	 * Runs before rendering and can short-circuit by returning a Response.
	 */
	middleware?: readonly PageMiddlewareEntry[];
	/**
	 * The Page's request handler: it receives the request, its Params and Query, and the Locals its middleware
	 * provided, and returns the props `render` and `metadata` receive.
	 *
	 * @remarks
	 * It runs on every request and never at build. For a hydrated Page what it returns reaches the browser, so it
	 * returns only what the browser may see.
	 */
	props?: GetRequestProps<T, TLocals>;
	/**
	 * Declares browser dependencies for the page, or resolves them from Params and Query.
	 *
	 * @remarks
	 * The resolver receives no `props`: the build plans the Page once per `paths` entry without running `props`.
	 */
	dependencies?: DynamicPageDependenciesInput;
}

/**
 * Page options with a `middleware` list whose locals type `locals` in `props` and in the layout entries.
 *
 * @remarks
 * `locals` is exactly what the list provides, a later entry overriding an earlier one.
 */
export type PageOptionsWithTypedLocals<T, E, M extends readonly PageMiddlewareEntry[]> = Omit<
	DynamicPageOptions<T, E, ListLocals<M>>,
	'middleware'
> & {
	middleware: M;
};

/**
 * Options for creating a page with eco.page()
 *
 * Define paths, props, and metadata inline. When using
 * `middleware`, `cache` must be set to `'dynamic'` because middleware
 * runs on every request and caching would bypass middleware effects.
 * A Dynamic Page's `props` receives the request; a Static or revalidating Page's `props` receives only the build
 * context.
 *
 * @template T - The props type for the page
 * @template E - The element/return type (defaults to EcoPagesElement for Kita, use ReactNode for React)
 */
export type PageOptions<T, E = EcoPagesElement> = StaticPageOptions<T, E> | DynamicPageOptions<T, E>;

/**
 * The eco namespace interface
 */
export interface Eco {
	/**
	 * Create a reusable component with dependencies and optional lazy-loading.
	 * @template P - Props type
	 * @template E - Element/return type (EcoPagesElement for Kita, ReactNode for React)
	 */
	component: <P = {}, E = EcoPagesElement>(options: EcoComponentOptions<P, E>) => EcoComponent<P, E>;

	/**
	 * Render a component explicitly, with an optional `children` argument.
	 *
	 * This is useful when authoring crosses integration boundaries and inline JSX
	 * would otherwise force one file to model multiple JSX namespaces.
	 */
	embed: {
		<TComponent extends EcoComponent>(
			component: CallableComponentOf<TComponent>,
			props: PropsOf<TComponent>,
		): ResultOf<TComponent>;
		<TComponent extends EcoComponent>(
			component: CallableComponentOf<TComponent>,
			props: EmbedPropsOf<TComponent>,
			children: ChildrenOf<TComponent> | unknown,
		): ResultOf<TComponent>;
	};

	/**
	 * Create a document shell component for the HTML wrapper.
	 */
	html: <E = EcoPagesElement>(options: HtmlOptions<E>) => EcoHtmlComponent<E>;

	/**
	 * Create a route layout component.
	 */
	layout: <E = EcoPagesElement, P extends LayoutProps<unknown> = LayoutProps<E>>(
		options: LayoutOptions<E, P>,
	) => EcoComponent<P, E>;

	/**
	 * Create a page component with type-safe props from `props`.
	 * Returns an EcoPageComponent with attached paths, props, and metadata.
	 */
	page: {
		<T = {}, E = EcoPagesElement, const M extends readonly PageMiddlewareEntry[] = readonly PageMiddlewareEntry[]>(
			options: PageOptionsWithTypedLocals<T, E, M>,
		): EcoPageComponent<T>;
		<T = {}, E = EcoPagesElement>(options: StaticPageOptions<T, E>): EcoPageComponent<T>;
		<T = {}, E = EcoPagesElement>(options: DynamicPageOptions<T, E>): EcoPageComponent<T>;
	};

	/**
	 * Declare a Generated File: the default export of a `<name>.<ext>.file.ts` route file, whose `content` the build
	 * writes as a file for each path `paths` lists.
	 */
	file: (options: GeneratedFileOptions) => GeneratedFile;
}
