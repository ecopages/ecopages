import { eco } from '@ecopages/core';
import { EcoEmbed } from '@ecopages/kitajs/eco-embed';
import { EagerLazyIsland, WaitingLazyIsland } from '../components/lazy-island.solid.tsx';

export default eco.page({
	dependencies: { components: [EagerLazyIsland, WaitingLazyIsland] },
	metadata: () => ({ title: 'Lazy islands', description: 'Lazy islands' }),
	render: () => (
		<main>
			<EcoEmbed component={EagerLazyIsland} props={{}} />
			<EcoEmbed component={WaitingLazyIsland} props={{}} />
		</main>
	),
});
