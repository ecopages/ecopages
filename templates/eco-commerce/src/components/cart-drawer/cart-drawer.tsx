import { eco } from '@ecopages/core';
import { RuiButton } from '@ecopages/radiant-ui/button';
import { RuiDialog } from '@ecopages/radiant-ui/dialog';
import { orderUrl } from '@/lib/storefront/urls';
import './cart-drawer.css';

/**
 * The cart drawer: a dialog the header cart link opens when JavaScript runs.
 *
 * @remarks
 * Its script is not lazy. The cart link, an added product and the `open_cart` agent tool open the drawer from outside
 * this element, so no trigger on it could load the script in time for the first of them.
 */
export const CartDrawer = eco.component({
	dependencies: {
		scripts: ['./cart-drawer.script.ts'],
	},
	render: () => (
		<cart-drawer data-eco-persist="cart-drawer">
			<RuiDialog title="Your cart" class="cart-drawer">
				<cart-lines />
				<RuiButton href={orderUrl()} variant="filled" class="cart-drawer__order">
					Review order
				</RuiButton>
			</RuiDialog>
		</cart-drawer>
	),
});
