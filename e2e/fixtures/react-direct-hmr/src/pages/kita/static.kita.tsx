/** @jsxImportSource @kitajs/html */
import { eco } from '@ecopages/core';
import { Panel } from '@/components/islands/panel';

export default eco.page({
	metadata: () => ({ title: 'Kita static', description: 'A React Component rendered as static HTML on a Kita Page' }),
	render: () => (
		<main>
			<Panel>
				<span data-testid="kita-child">kita child</span>
			</Panel>
		</main>
	),
});
