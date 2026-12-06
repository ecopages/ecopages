/** @jsxImportSource @kitajs/html */
import { eco } from '@ecopages/core';
import { IslandCounter } from '@/components/islands/island-counter';
import { Panel } from '@/components/islands/panel';

export default eco.page({
	metadata: () => ({ title: 'Kita islands', description: 'React islands on a Kita Page' }),
	render: () => (
		<main data-testid="kita-island-page">
			<h1>Kita islands</h1>
			<IslandCounter />
			<Panel />
		</main>
	),
});
