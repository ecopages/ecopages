import { serverComponent } from '@ecopages/react/server';
import { z } from 'zod';

export const OrderNote = serverComponent({
	input: z.object({ order: z.number() }),
	render: ({ order }) => <p data-testid="order-note">Order {order}, written by a shared package.</p>,
});
