import { eco } from '@ecopages/core';
import { CaseLayout } from '../layouts/case-layout';
import { CardLoader } from '../controls/card-loader';

export default eco.page({
	cache: 'dynamic',
	layout: {
		component: CaseLayout,
		props: () => ({
			look: 'each click loads a card the server rendered. The button inside a card works, and earlier cards keep their count.',
		}),
	},
	metadata: () => ({ title: 'A function that returns React', description: 'Server parts and functions' }),
	render: () => (
		<>
			<h1>A function that returns React</h1>
			<CardLoader />
		</>
	),
});
