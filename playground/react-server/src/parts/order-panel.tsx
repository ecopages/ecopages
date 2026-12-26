import { HttpError } from '@ecopages/core/errors';
import { serverComponent } from '@ecopages/react/server';
import { z } from 'zod';
import { RefreshButton } from '../controls/refresh-button';
import { db } from '../data/db';
import { requireUser } from '../functions/guards';

export const OrderPanel = serverComponent({
	input: z.object({ orderId: z.string() }),
	refresh: {
		middleware: [requireUser],
		check: async ({ input, locals }) => {
			if ((await db.orderOwner(input.orderId)) !== locals.user.name) throw HttpError.NotFound('No such order');
		},
	},
	render: async ({ orderId }) => {
		const order = await db.packOne(orderId);
		if (!order) return <p>No such order</p>;
		return (
			<section data-testid={`order-${orderId}`}>
				<p>
					Order {order.id} of {order.owner}: <strong data-testid="packed">{order.packed}</strong> packed
				</p>
				<RefreshButton />
			</section>
		);
	},
});
