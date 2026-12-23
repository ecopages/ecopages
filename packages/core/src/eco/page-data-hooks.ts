import type {
	DynamicEcoPageComponent,
	DynamicPageStatics,
	EcoComponent,
	EcoPageComponent,
	NoRouteProps,
	PagePropsFor,
	StaticPageStatics,
} from '../types/contracts.ts';
import type { DynamicPageOptions, PageOptions, StaticPageOptions } from '../types/eco-api-types.ts';
import type { CacheStrategy } from '../types/cache-types.ts';

/**
 * Adds the options `eco.page()` keeps on the Page to its rendered component.
 *
 * @remarks
 * The `props` and dependency hooks are kept by Cache Strategy, so the result is the matching member of
 * {@link EcoPageComponent}: a Dynamic Page's hooks take the request context, any other Page's the build context.
 */
export function attachPageOptions<T, E>(
	component: EcoComponent<PagePropsFor<T>>,
	options: PageOptions<T, E>,
): EcoPageComponent<T> {
	const statics = options.cache === 'dynamic' ? createDynamicStatics(options) : createStaticStatics(options);
	if (options.stream !== undefined) statics.stream = options.stream;
	if (options.paths) statics.paths = options.paths;
	if (options.metadata) statics.metadata = options.metadata;
	if (options.middleware) statics.middleware = options.middleware;
	return Object.assign(component, statics);
}

function createDynamicStatics<T, E>(options: DynamicPageOptions<T, E>): DynamicPageStatics<T> {
	const statics: DynamicPageStatics<T> = { cache: 'dynamic' };
	if (options.props) statics.props = options.props;
	if (typeof options.dependencies === 'function') statics.resolveDependencies = options.dependencies;
	return statics;
}

function createStaticStatics<T, E>(options: StaticPageOptions<T, E>): StaticPageStatics<T> {
	const statics: StaticPageStatics<T> = {};
	if (options.cache) statics.cache = options.cache;
	if (options.props) statics.props = options.props;
	if (typeof options.dependencies === 'function') statics.resolveDependencies = options.dependencies;
	return statics;
}

/**
 * Whether a loaded Page declares `cache: 'dynamic'`, read from an untyped module export or a typed Page.
 *
 * @remarks
 * It narrows to the Dynamic Page member of {@link EcoPageComponent}, so code that holds a loaded module calls it
 * instead of reading `cache` itself.
 */
export function isDynamicPage(page: unknown): page is DynamicEcoPageComponent<any> {
	return typeof page === 'function' && 'cache' in page && page.cache === 'dynamic';
}

/**
 * Fails for a Page that sets `stream: true` and is not a Dynamic Page.
 *
 * @remarks
 * Any other Page is stored as one finished document. A full `ctx.render()` does not call this, since its response is
 * never cached.
 * @throws Naming `file`.
 */
export function assertStreamingPageIsDynamic(page: unknown, file: string): void {
	if (typeof page !== 'function' || !('stream' in page) || page.stream !== true || isDynamicPage(page)) return;
	throw new Error(
		`[ecopages] ${file} sets stream: true but is not a Dynamic Page. Add cache: 'dynamic' or remove stream.`,
	);
}

/**
 * Whether a loaded Page can only be served by a running server: it is a Dynamic Page, its Cache Strategy
 * revalidates (an object, or a function that returns one), or it lists middleware.
 *
 * @remarks
 * A Static Page is a file in `dist/`, so a build with only Static Pages needs no server. A Dynamic Page renders on
 * each request, and a revalidating Page regenerates when it goes stale, so `ecopages build` emits the server bundle
 * `ecopages start` runs for either. A Page that declares no `cache`, an HTML Page included, uses
 * `defaultStrategy`, the app's `cache.defaultStrategy`, so that default can need a server too.
 */
export function pageNeedsServer(page: unknown, defaultStrategy: CacheStrategy = 'static'): boolean {
	const declared = typeof page === 'function' && 'cache' in page ? page.cache : undefined;
	const middleware = typeof page === 'function' && 'middleware' in page ? page.middleware : undefined;
	const cache = declared ?? defaultStrategy;
	const revalidates = typeof cache === 'function' || (typeof cache === 'object' && cache !== null);
	return cache === 'dynamic' || revalidates || (Array.isArray(middleware) && middleware.length > 0);
}

/** The keys of {@link NoRouteProps}, listed once so the type and this check cannot drift apart. */
const ROUTE_PROPS: Record<keyof NoRouteProps, true> = { params: true, query: true };

/**
 * Throws when a Page's `props` hook returned a key that {@link NoRouteProps} bars.
 *
 * @remarks
 * The hook's type rejects those keys; this catches a hook whose types do not, such as one that returns `any` or a
 * Page written in JavaScript. A `null` or `undefined` result passes, and so does a barred key set to `undefined`, which
 * the type allows and the route overwrites.
 */
export function assertNoRouteProps(props: unknown, source: string): void {
	if (typeof props !== 'object' || props === null) return;
	for (const key of Object.keys(ROUTE_PROPS)) {
		if (Object.hasOwn(props, key) && Reflect.get(props, key) !== undefined) {
			throw new Error(
				`[ecopages] The props hook of ${source} returned "${key}", a key render receives from the route. Rename the prop.`,
			);
		}
	}
}
