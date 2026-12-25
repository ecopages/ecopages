/** @jsxImportSource @solidjs/web */
import { eco } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { Counter } from '../components/counter.solid.tsx';
import { FailingBadge } from '../components/failing-badge.kita.tsx';
import { Late } from '../components/late.solid.tsx';

export default eco.page<object, JSX.Element>({
	cache: 'dynamic',
	stream: true,
	dependencies: { components: [FailingBadge] },
	metadata: () => ({ title: 'Dropped', description: 'Dropped' }),
	render: (props) => (
		<main>
			<Late name="lost" gate={props.query?.gate}>
				<FailingBadge />
				<Late name="nested" gate={props.query?.gate} />
			</Late>
			<Late name="last" gate={props.query?.gate}>
				<Counter name="last-counter" />
			</Late>
		</main>
	),
});
