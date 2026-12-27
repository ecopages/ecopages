import { eco } from '@ecopages/core';
import { EcoEmbed } from '@ecopages/kitajs/eco-embed';
import { Counter } from '../components/counter.react';

export default eco.page({
	dependencies: { components: [Counter] },
	metadata: () => ({ title: 'Kita view', description: 'Kita view' }),
	render: () => (
		<main>
			<h1>kita-view</h1>
			<EcoEmbed component={Counter} props={{}} />
		</main>
	),
});
