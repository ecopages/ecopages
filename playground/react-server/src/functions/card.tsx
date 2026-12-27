import { anyone } from '@ecopages/core';
import { serverFunction } from '@ecopages/react/server';
import { z } from 'zod';
import { Stepper } from '../controls/stepper';
import { connection, db } from '../data/db';

export const loadCard = serverFunction({
	input: z.object({ id: z.string() }),
	middleware: [anyone],
	handler: async ({ input }) => {
		const product = await db.product(input.id);
		return (
			<section data-testid="card">
				<h2>Card of {product?.name ?? 'nothing'}</h2>
				<p>{connection}</p>
				<Stepper label={`card-${input.id}`} />
			</section>
		);
	},
});
