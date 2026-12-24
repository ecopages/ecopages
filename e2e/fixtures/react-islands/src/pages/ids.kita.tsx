import { eco } from '@ecopages/core';
import { Island } from '../components/island.react.tsx';
import { SiteLayout } from '../layouts/site.layout.kita.tsx';

export default eco.page({
	layout: SiteLayout,
	dependencies: { components: [Island] },
	metadata: () => ({ title: 'ids', description: 'ids' }),
	render: () => (
		<>
			<h1>ids</h1>
			<Island name="ids-first" />
			<Island name="ids-second" />
			<a href="/ids-next/">ids-next</a>
			<a href="/policy/?policy=strict-dynamic">policy</a>
		</>
	),
});
