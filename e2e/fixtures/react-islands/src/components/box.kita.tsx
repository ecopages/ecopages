import { eco } from '@ecopages/core';
import { EcoEmbed } from '@ecopages/kitajs/eco-embed';
import { Island } from './island.react.tsx';

/** A Kita Component that shows a React island, for a React Page. */
export const Box = eco.component<{ name: string }>({
	dependencies: { components: [Island] },
	render: ({ name }) => (
		<section>
			<EcoEmbed component={Island} props={{ name: `${name}-first` }} />
			<EcoEmbed component={Island} props={{ name: `${name}-second` }} />
		</section>
	),
});
