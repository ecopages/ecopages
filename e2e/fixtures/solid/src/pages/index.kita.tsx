import { eco } from '@ecopages/core';
import { Badge } from '../components/badge.kita.tsx';
import { CounterIsland } from '../components/counter.solid.tsx';
import { PanelIsland } from '../components/panel.solid.tsx';
import { ReactCounter } from '../components/react-counter.react.tsx';

export default eco.page({
	dependencies: { components: [Badge, CounterIsland, PanelIsland, ReactCounter] },
	metadata: () => ({ title: 'Islands', description: 'Islands' }),
	render: () => (
		<main>
			<a href="/finished/" data-testid="to-finished">
				Finished
			</a>
			<a href="/mixed/" data-testid="to-mixed">
				Mixed
			</a>
			<CounterIsland name="one" />
			<CounterIsland name="two" start={5}>
				<Badge label="child" />
			</CounterIsland>
			<PanelIsland />
			<ReactCounter name="react" />
		</main>
	),
});
