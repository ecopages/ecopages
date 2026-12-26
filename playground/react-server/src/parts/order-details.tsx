import { HttpError } from '@ecopages/core/errors';
import { serverComponent } from '@ecopages/react/server';
import { z } from 'zod';
import { Stepper } from '../controls/stepper';

/** An `old-` id moved, and any other that is no number does not exist. */
async function Order({ id }: { id: string }) {
	await new Promise((resolve) => setImmediate(resolve));
	if (id.startsWith('old-')) {
		throw new Response(null, { status: 307, headers: { Location: `../${id.slice('old-'.length)}/` } });
	}
	if (!/^\d+$/.test(id)) throw HttpError.NotFound(`There is no order ${id}`);
	return <p data-testid="order">Order {id}</p>;
}

export const OrderDetails = serverComponent({
	input: z.object({ id: z.string() }),
	render: ({ id }) => (
		<section>
			<Stepper label="order" />
			<Order id={id} />
		</section>
	),
});
