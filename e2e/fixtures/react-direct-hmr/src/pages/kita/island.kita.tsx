/** @jsxImportSource @kitajs/html */
import { eco } from '@ecopages/core';
import { EcoEmbed } from '@ecopages/kitajs/eco-embed';
import { IslandCounter } from '@/components/islands/island-counter';
import { Panel } from '@/components/islands/panel';

export default eco.page({
	metadata: () => ({ title: 'Kita islands', description: 'React islands on a Kita Page' }),
	render: () => (
		<main data-testid="kita-island-page">
			<h1>Kita islands</h1>
			<EcoEmbed component={IslandCounter} props={{}} />
			<EcoEmbed component={Panel} props={{}} />
		</main>
	),
});
