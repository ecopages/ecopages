/** @jsxImportSource @kitajs/html */
import { eco } from '@ecopages/core';
import { EcoEmbed } from '@ecopages/kitajs/eco-embed';
import { IslandCounter } from '@/components/islands/island-counter';
import { LabeledIsland } from '@/components/islands/labeled-island';

/** A Kita Component that shows two React islands and prints nothing of their modules. */
export const IslandBox = eco.component({
	dependencies: { components: [IslandCounter, LabeledIsland] },
	render: () => (
		<section>
			<EcoEmbed component={IslandCounter} props={{}} />
			<EcoEmbed component={LabeledIsland} props={{}} />
		</section>
	),
});
