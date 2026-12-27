import { eco } from '@ecopages/core';
import { strictPolicy } from '../functions/strict-policy';
import { CardLoader } from '../controls/card-loader';
import { CaseLayout } from '../layouts/case-layout';
import { LiveStock } from '../parts/live-stock';

export default eco.page({
	cache: 'dynamic',
	middleware: [strictPolicy],
	layout: {
		component: CaseLayout,
		props: () => ({
			look: 'the page sends a Content-Security-Policy that runs only scripts with its nonce. The button, Refresh and Load a card work, and the console shows no error.',
		}),
	},
	metadata: () => ({ title: 'A strict policy', description: 'Server parts and functions' }),
	render: () => (
		<>
			<h1>A strict policy</h1>
			<LiveStock productId="3" />
			<CardLoader />
		</>
	),
});
