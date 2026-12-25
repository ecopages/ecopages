import { serverComponent } from '@ecopages/react-server';
import { z } from 'zod';
import { Stepper } from '../controls/stepper';
import { db } from '../data/db';

/** The markup of `StockList` as a server part with a client component, sent as HTML and Flight. */
export const CompareFlightPart = serverComponent({
	input: z.object({ productId: z.string() }),
	render: async ({ productId }) => {
		const product = (await db.product(productId))!;
		return (
			<section className="stock-report" data-part={product.id}>
				<h2>
					{product.name}: {product.count} left
				</h2>
				<Stepper label="compare" />
				<ul>
					{product.notes.map((note) => (
						<li key={note}>{note}</li>
					))}
				</ul>
			</section>
		);
	},
});
