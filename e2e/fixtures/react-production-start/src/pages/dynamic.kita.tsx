import { eco } from '@ecopages/core';
import { EcoEmbed } from '@ecopages/kitajs/eco-embed';
import { Counter } from '../components/counter.react';
import { PackageBadge } from '../components/package-badge.kita';

export default eco.page({
	cache: 'dynamic',
	dependencies: { components: [Counter] },
	metadata: () => ({ title: 'React island on a dynamic Page', description: 'React island on a dynamic Page' }),
	render: () => (
		<main>
			<h1>react-island-dynamic-page</h1>
			<EcoEmbed component={Counter} props={{}} />
			<PackageBadge />
		</main>
	),
});
