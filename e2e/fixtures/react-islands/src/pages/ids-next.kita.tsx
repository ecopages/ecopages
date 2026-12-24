import { eco } from '@ecopages/core';
import { Island } from '../components/island.react.tsx';
import { SiteLayout } from '../layouts/site.layout.kita.tsx';

export default eco.page({
	layout: SiteLayout,
	dependencies: { components: [Island] },
	metadata: () => ({ title: 'ids-next', description: 'ids-next' }),
	render: () => (
		<>
			<h1>ids-next</h1>
			<Island name="ids-next-first" />
			<Island name="ids-next-second" />
			<a href="/ids/">ids</a>
			<a href="/policy/?policy=strict-dynamic">policy</a>
		</>
	),
});
