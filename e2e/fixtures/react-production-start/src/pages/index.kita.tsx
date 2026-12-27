import { eco } from '@ecopages/core';
import { EcoEmbed } from '@ecopages/kitajs/eco-embed';
import { Counter } from '../components/counter.react';

export default eco.page({
	dependencies: { components: [Counter] },
	metadata: () => ({ title: 'React island', description: 'React island' }),
	render: () => (
		<main>
			<h1>react-island-page</h1>
			<EcoEmbed component={Counter} props={{}} />
		</main>
	),
});
