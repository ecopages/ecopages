import { serverComponent } from '@ecopages/react/server';
import { z } from 'zod';
import { Stepper } from '../controls/stepper';

async function Line({ name, ms }: { name: string; ms: number }) {
	await new Promise((resolve) => setTimeout(resolve, ms));
	return <p data-testid={`line-${name}`}>Line {name}</p>;
}

/** An `async` component with no `Suspense` around it, so its row follows the rest of the Flight output. */
export const LateLines = serverComponent({
	input: z.object({ name: z.string(), ms: z.number() }),
	render: ({ name, ms }) => (
		<section>
			<Stepper label={name} />
			<Line name={name} ms={ms} />
		</section>
	),
});

export const LateOuter = serverComponent({
	input: z.object({}),
	render: () => (
		<div>
			<LateLines name="nested" ms={30} />
		</div>
	),
});
