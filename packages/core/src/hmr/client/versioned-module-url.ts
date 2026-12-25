/**
 * The URL the document preloads the module of `moduleUrl` at, or `moduleUrl` when it preloads none.
 *
 * @remarks
 * A host element names its module without a version, since a host whose markup changed loses its state on a soft
 * reload. The server stamps the version on the preload link of the same module, which is the URL other modules import
 * it at, so importing it there keeps the module one instance.
 */
export function findVersionedUrl(moduleUrl: string): string {
	const { pathname } = new URL(moduleUrl, location.href);
	const links = [...document.querySelectorAll<HTMLLinkElement>('link[rel="modulepreload"][href]')];
	const link = links.findLast(({ href }) => new URL(href).pathname === pathname);
	return link?.getAttribute('href') ?? moduleUrl;
}
