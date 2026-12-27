import { serverComponent } from '@ecopages/react/server';
import { Suspense } from 'react';
import { z } from 'zod';
import { Stepper } from '../controls/stepper';

/** Never answers, so the render leaves it out when its time limit passes. */
const Never = () => new Promise<never>(() => undefined);

export const TimedOut = serverComponent({
	input: z.object({}),
	render: () => (
		<section>
			<Stepper label="timed-out" />
			<Suspense fallback={<p data-testid="timeout-fallback">Still counting</p>}>
				<Never />
			</Suspense>
		</section>
	),
});
