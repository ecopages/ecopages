/** @jsxImportSource @kitajs/html */
import { eco } from '@ecopages/core';
import { MixedCounter } from '@/components/islands/mixed-counter';
import { Panel } from '@/components/islands/panel';

export default eco.page({
	metadata: () => ({ title: 'Kita mixed', description: 'A Kita Page with a React island and static React HTML' }),
	render: () => (
		<main>
			<MixedCounter />
			<Panel>
				<span data-testid="kita-child">kita child</span>
			</Panel>
		</main>
	),
});
