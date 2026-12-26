import { eco } from '@ecopages/core';
import { LazyLoader } from '../controls/lazy-loader';
import { CaseLayout } from '../layouts/case-layout';
import { LazyPart } from '../parts/lazy-part';

export default eco.page({
	cache: 'dynamic',
	layout: {
		component: CaseLayout,
		props: () => ({
			look: 'each paragraph loads a script of its own when you click it, also after a refresh of the part.',
		}),
	},
	metadata: () => ({ title: 'Lazy scripts in server parts', description: 'Server parts and functions' }),
	render: () => (
		<>
			<h1>Lazy scripts in server parts</h1>
			<LazyPart />
			<LazyLoader />
		</>
	),
});
