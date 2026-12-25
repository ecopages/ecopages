/** @jsxImportSource @kitajs/html */
import { eco } from '@ecopages/core';
import { EcoEmbed } from '@ecopages/kitajs/eco-embed';
import { ISLAND_LABEL, LabeledIsland } from '@/components/islands/labeled-island';

/** A Kita Component that shows a React island and prints a constant of the island's module. */
export const LabelBox = eco.component({
	dependencies: { components: [LabeledIsland] },
	render: () => (
		<section>
			<p data-testid="kita-label">{ISLAND_LABEL}</p>
			<EcoEmbed component={LabeledIsland} props={{}} />
		</section>
	),
});
