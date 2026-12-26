import { eco } from '@ecopages/core';
import { CaseLayout } from '../layouts/case-layout';
import { IslandBox } from '../parts/island-box';

export default eco.page({
	cache: 'dynamic',
	layout: {
		component: CaseLayout,
		props: () => ({
			look: 'click both buttons. Then start the demo with DEMO_ROUTER=off, where the page does not hydrate: both still work, and the script of the second loads when you point at it.',
		}),
	},
	metadata: () => ({ title: 'Islands in a server part', description: 'Server parts and functions' }),
	render: () => (
		<>
			<h1>Islands in a server part</h1>
			<IslandBox />
		</>
	),
});
