import { getCommerce } from '@/lib/commerce/provider.server';

/**
 * The document title of a catalog page: its own name, then the store's.
 *
 * @remarks
 * For cached Pages only. It asks the provider for the store, which a Page rendered on every request, such as the cart
 * or the search, would pay for each time; those are not indexed and keep a plain title.
 */
export async function pageTitle(title: string): Promise<string> {
	const store = await getCommerce().getStore();
	return `${title} | ${store.name}`;
}
