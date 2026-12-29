import { eco } from '@ecopages/core';
import { EcoEmbed } from '@ecopages/kitajs/eco-embed';
import { ReactIslandOwner } from '../components/island-owner.react.tsx';
import { SolidIslandOwner } from '../components/island-owner.solid.tsx';
import { ReactCounter } from '../components/react-counter.react.tsx';

export default eco.page({
	render: () => (
		<main>
			<EcoEmbed component={ReactIslandOwner} props={{}} />
			<EcoEmbed component={SolidIslandOwner} props={{}}>
				<EcoEmbed component={ReactCounter} props={{ name: 'nested-react' }} />
			</EcoEmbed>
		</main>
	),
});
