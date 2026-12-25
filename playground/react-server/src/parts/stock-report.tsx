import { createHash } from 'node:crypto';
import { serverComponent } from '@ecopages/react/server';
import { z } from 'zod';
import { connection, db } from '../data/db';
import { receiptNumber } from '../data/receipts.server';
import './stock-report.css';

/** Stands for a secret written into the file, which must reach no browser file. */
const REPORT_KEY = 'REPORT_KEY_LITERAL';

export const StockReport = serverComponent({
	input: z.object({ productId: z.string(), limit: z.number().default(200) }),
	render: async ({ productId, limit }) => {
		const product = await db.product(productId);
		if (!product) return <p>No such product.</p>;
		return (
			<section className="stock-report" data-part={productId}>
				<h2>
					{product.name}: {product.count} left
				</h2>
				<p>{connection}</p>
				<p data-testid="seal">
					{createHash('sha256')
						.update(REPORT_KEY + receiptNumber())
						.digest('hex')}
				</p>
				<ul>
					{product.notes.slice(0, limit).map((note) => (
						<li key={note}>{note}</li>
					))}
				</ul>
			</section>
		);
	},
});
