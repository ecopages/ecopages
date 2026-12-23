/** @jsxImportSource react */
import type { PageQuery } from '@ecopages/core';
import { waitFor } from '../lib/gates.ts';
import { Counter } from './counter.react.tsx';
import { FailingBadge } from './failing-badge.kita.tsx';
import { GeneratedId } from './generated-id.react.tsx';
import { EarlySheet, SharedStyles } from './shared-styles.react.tsx';
import { Ready, Slow } from './slow.react.tsx';

/** Boundaries that lose their content to a failing Kita Component: a whole one, and one React sends in two parts. */
export function DroppedContent({ query }: { query?: PageQuery }) {
	const gate = query?.gate;
	const early = (
		<Ready after={waitFor(gate, 'sheet')}>
			<EarlySheet />
		</Ready>
	);
	return (
		<section>
			<Slow name="lost" after={waitFor(gate, 'lost')} early={early}>
				<SharedStyles />
				<p data-testid="lost">Lost content</p>
				<FailingBadge />
				<Slow name="nested" after={waitFor(gate, 'nested')}>
					<p data-testid="nested">Nested content</p>
				</Slow>
			</Slow>
			<Slow name="parts" after={waitFor(gate, 'lost')}>
				<p data-testid="first-part">First part</p>
				<div>
					<Ready after={waitFor(gate, 'second-part')}>
						<p data-testid="second-part">Second part</p>
						<FailingBadge />
					</Ready>
				</div>
			</Slow>
			<Slow name="last" after={waitFor(gate, 'last')} early={early}>
				<SharedStyles />
				<p data-testid="last" className="shared">
					Last content
				</p>
				<GeneratedId name="last" />
				<Counter name="last-counter" />
			</Slow>
			<Slow name="end" after={waitFor(gate, 'end')} />
		</section>
	);
}
