/**
 * The response header that holds the `revalidate` time of a page, in seconds, for the client routers.
 *
 * @remarks
 * `Cache-Control` makes a browser ask for a timed page as it does for a static one, and states the time only as
 * `s-maxage`, which some CDNs remove. Without a header of its own, a router behind such a CDN would take the page for a
 * static one and keep it for the session.
 */
export const REVALIDATE_HEADER = 'x-ecopages-revalidate';
