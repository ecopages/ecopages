import { toPagePath } from '@ecopages/core';

/**
 * The storefront's public URLs, shared by pages, `/llms.txt`, Markdown views, JSON-LD and MCP tools so every
 * surface links to the same place.
 *
 * @remarks
 * Page paths go through `toPagePath()`, since `/llms.txt`, Markdown views, JSON-LD and MCP tools hand them to
 * agents, which should get the URL a Page is served at rather than one that redirects.
 */
export const storePaths = {
	product: (handle: string) => toPagePath(`/products/${encodeURIComponent(handle)}`),
	productMarkdown: (handle: string) => `/products/${encodeURIComponent(handle)}.md`,
	collection: (handle: string) => toPagePath(`/collections/${encodeURIComponent(handle)}`),
	search: (query = '') => toPagePath(query ? `/search?q=${encodeURIComponent(query)}` : '/search'),
	policies: () => toPagePath('/policies'),
	policy: (handle: string) => toPagePath(`/policies/${encodeURIComponent(handle)}`),
	cart: () => toPagePath('/cart'),
	cartApi: '/api/cart',
	agentTool: (name: string) => `/api/agent-tools/${encodeURIComponent(name)}`,
	demoCheckout: () => toPagePath('/demo-checkout'),
	mcp: '/mcp',
	ucpProfile: '/.well-known/ucp',
	ucpMcp: '/api/ucp/mcp',
	llms: '/llms.txt',
} as const;

/**
 * The handles Shopify gives the standard policies, which the demo catalog uses too.
 */
export const POLICY_HANDLES = {
	shipping: 'shipping-policy',
	refund: 'refund-policy',
	privacy: 'privacy-policy',
	terms: 'terms-of-service',
} as const;

/**
 * The product handle in a `/products/<handle>` path or URL, or its Markdown view `/products/<handle>.md`;
 * `null` for any other path.
 */
export function productHandleFromPath(path: string): string | null {
	const match = /^(?:https?:\/\/[^/]+)?\/products\/([^/?#]+?)(?:\.md|\/)?(?:[?#].*)?$/u.exec(path);
	return match ? decodeURIComponent(match[1] ?? '') : null;
}

/**
 * Makes a URL absolute against the site origin: a storefront path, or a URL a provider returned, which may be
 * root-relative or already absolute.
 */
export function resolveUrl(origin: string, url: string): string {
	return new URL(url, `${origin.replace(/\/+$/u, '')}/`).href;
}
