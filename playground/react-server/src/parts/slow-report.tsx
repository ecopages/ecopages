import { anyone } from '@ecopages/core';
import { serverComponent } from '@ecopages/react/server';
import { Suspense } from 'react';
import { z } from 'zod';
import { RefreshButton } from '../controls/refresh-button';
import { Stepper } from '../controls/stepper';
import { db } from '../data/db';

async function SlowTotal({ ms }: { ms: number }) {
	const total = await db.slowTotal(ms);
	return (
		<p data-testid="slow-total">
			Total after {ms} ms: {total} <Stepper label="in-slow" />
		</p>
	);
}

export const SlowReport = serverComponent({
	input: z.object({ ms: z.number() }),
	refresh: { middleware: [anyone] },
	render: ({ ms }) => (
		<section>
			<Stepper label="before-slow" /> <RefreshButton />
			<Suspense fallback={<p data-testid="slow-fallback">Counting the stock</p>}>
				<SlowTotal ms={ms} />
			</Suspense>
		</section>
	),
});
