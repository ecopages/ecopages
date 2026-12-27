/** @jsxImportSource @kitajs/html */
import { eco } from '@ecopages/core';
import { EcoEmbed } from '@ecopages/kitajs/eco-embed';
import { ISLAND_LABEL, LabeledIsland } from '@/components/islands/labeled-island';

export default eco.page({
	metadata: () => ({ title: 'Kita label', description: 'A Kita Page that prints a constant of its React island' }),
	render: () => (
		<main>
			<p data-testid="kita-label">{ISLAND_LABEL}</p>
			<EcoEmbed component={LabeledIsland} props={{}} />
		</main>
	),
});
