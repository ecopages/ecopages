import { anyone } from '@ecopages/core';
import { serverComponent } from '@ecopages/react/server';
import { z } from 'zod';
import { RefreshButton } from '../controls/refresh-button';
import { Stepper } from '../controls/stepper';
import { connection, db } from '../data/db';

export const LiveStock = serverComponent({
	input: z.object({ productId: z.string() }),
	refresh: { middleware: [anyone] },
	render: async ({ productId }) => {
		const product = await db.sellOne(productId);
		return (
			<section data-testid="live-stock">
				<p>
					{product.name}: <strong data-testid="left">{product.count}</strong> left
				</p>
				<p>{connection}</p>
				<Stepper label="in-part" /> <RefreshButton />
			</section>
		);
	},
});
