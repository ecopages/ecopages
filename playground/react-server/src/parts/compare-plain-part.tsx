import { serverComponent } from '@ecopages/react-server';
import { z } from 'zod';
import { db } from '../data/db';

/** The markup of `StockList` as a server part, sent as HTML only. */
export const ComparePlainPart = serverComponent({
	input: z.object({ productId: z.string() }),
	render: async ({ productId }) => {
		const product = (await db.product(productId))!;
		return (
			<section className="stock-report" data-part={product.id}>
				<h2>
					{product.name}: {product.count} left
				</h2>
				<ul>
					{product.notes.map((note) => (
						<li key={note}>{note}</li>
					))}
				</ul>
			</section>
		);
	},
});
