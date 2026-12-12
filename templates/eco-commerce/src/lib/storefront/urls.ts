import { toPagePath } from '@ecopages/core';

type Handle = { handle: string };

export function collectionUrl(collection: Handle): string {
	return toPagePath(`/collections/${collection.handle}`);
}

export function categoryUrl(collection: Handle, category: Handle): string {
	return toPagePath(`/collections/${collection.handle}/${category.handle}`);
}

/** A subcategory listing; page 1 is the subcategory's own URL. */
export function subcategoryUrl(collection: Handle, category: Handle, subcategory: Handle, page = 1): string {
	const base = `/collections/${collection.handle}/${category.handle}/${subcategory.handle}`;
	return toPagePath(page > 1 ? `${base}/page/${page}` : base);
}

export function productUrl(product: Handle): string {
	return toPagePath(`/products/${product.handle}`);
}

export function orderUrl(): string {
	return toPagePath('/order');
}

export function searchUrl(): string {
	return toPagePath('/search');
}
