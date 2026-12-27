import { eco } from '@ecopages/core';
import { EcoEmbed } from '@ecopages/kitajs/eco-embed';
import { Island } from '../components/island.react.tsx';
import { SiteLayout } from '../layouts/site.layout.kita.tsx';

export default eco.page({
	layout: SiteLayout,
	dependencies: { components: [Island] },
	metadata: () => ({ title: 'ids-next', description: 'ids-next' }),
	render: () => (
		<>
			<h1>ids-next</h1>
			<EcoEmbed component={Island} props={{ name: 'ids-next-first' }} />
			<EcoEmbed component={Island} props={{ name: 'ids-next-second' }} />
			<a href="/ids/">ids</a>
			<a href="/policy/?policy=strict-dynamic">policy</a>
		</>
	),
});
