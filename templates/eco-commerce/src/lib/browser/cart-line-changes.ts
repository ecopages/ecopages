import { toast } from '@ecopages/radiant-ui/toast';
import { dispatchCartChange } from '@/lib/storefront/cart-events';
import { getCart } from '@/lib/webmcp/catalog-tools';
import { LineChanges } from './line-changes';
import { isStoreError, postCartChange } from './store-api';

/**
 * The page's one queue, which the order page and the cart drawer share.
 *
 * @remarks
 * It belongs to the module, not to an element: the order page renders again after a change, which replaces
 * `<order-lines>` while changes still wait. For the same reason it listens itself for the visitor leaving, and sends
 * what is left.
 */
export const lineChanges = new LineChanges({
	send: (variantId, quantity, signal) => postCartChange('/cart/update', { variantId, quantity }, { signal }),
	show: async (result) => {
		const cart = isStoreError(result) ? await getCart({}) : result;
		if (!isStoreError(cart)) dispatchCartChange({ cart });
	},
	refuse: (reason) => toast.error(reason),
});

window.addEventListener('pagehide', () => lineChanges.sendNow());
