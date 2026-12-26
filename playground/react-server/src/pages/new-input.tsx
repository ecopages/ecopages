import { eco } from '@ecopages/core';
import { ProductSwitch } from '../controls/product-switch';
import { CaseLayout } from '../layouts/case-layout';

export default eco.page({
	cache: 'dynamic',
	layout: {
		component: CaseLayout,
		props: () => ({
			look: 'a button gives the server component another product. The browser asks the server once, and the page stays as it is until the answer arrives.',
		}),
	},
	metadata: () => ({ title: 'New input for a server part', description: 'Server parts and functions' }),
	render: () => (
		<>
			<h1>New input for a server part</h1>
			<ProductSwitch />
		</>
	),
});
