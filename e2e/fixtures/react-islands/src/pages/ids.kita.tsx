import { eco } from '@ecopages/core';
import { EcoEmbed } from '@ecopages/kitajs/eco-embed';
import { Island } from '../components/island.react.tsx';
import { SiteLayout } from '../layouts/site.layout.kita.tsx';

export default eco.page({
	layout: SiteLayout,
	dependencies: { components: [Island] },
	metadata: () => ({ title: 'ids', description: 'ids' }),
	render: () => (
		<>
			<h1>ids</h1>
			<EcoEmbed component={Island} props={{ name: 'ids-first' }} />
			<EcoEmbed component={Island} props={{ name: 'ids-second' }} />
			<a href="/ids-next/">ids-next</a>
			<a href="/policy/?policy=strict-dynamic">policy</a>
		</>
	),
});
