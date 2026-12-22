/** @jsxImportSource react */
import type { PageQuery } from '@ecopages/core';
import { waitFor } from '../lib/gates.ts';
import { Counter } from './counter.react.tsx';
import { GeneratedId } from './generated-id.react.tsx';
import { Slow } from './slow.react.tsx';

const failing = (gate: Promise<void>) =>
	typeof window === 'undefined'
		? gate.then(() => {
				throw new Error('The report service is down');
			})
		: gate;

/** Boundaries that settle when the spec opens their gates, one nested and one that fails on the server only. */
export function Report({ query }: { query?: PageQuery }) {
	const gate = query?.gate;
	return (
		<section>
			<h1>Report</h1>
			<GeneratedId name="shell" />
			<Counter name="shell-counter" />
			<Slow name="first" after={waitFor(gate, 'first')}>
				<div data-testid="first">First content</div>
				<GeneratedId name="late" />
				<Counter name="late-counter" />
			</Slow>
			<Slow name="outer" after={waitFor(gate, 'outer')}>
				<div data-testid="outer">
					<Slow name="inner" after={waitFor(gate, 'inner')}>
						<div data-testid="inner">Inner content</div>
						<GeneratedId name="nested" />
					</Slow>
				</div>
			</Slow>
			{query?.failing && (
				<Slow name="failing" after={failing(waitFor(gate, 'failing'))}>
					<div data-testid="failing">Retried content</div>
				</Slow>
			)}
		</section>
	);
}
