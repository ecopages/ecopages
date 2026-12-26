import { eco } from '@ecopages/core';
import { OrderNote } from 'playground-react-server-shared/order-note';
import { OrderStatus } from '../controls/order-status';
import { CaseLayout } from '../layouts/case-layout';

export default eco.page({
	cache: 'dynamic',
	layout: {
		component: CaseLayout,
		props: () => ({
			look: 'the note and the function are declared in another package of the workspace. The button answers "packed", and no browser script holds the code of either.',
		}),
	},
	metadata: () => ({ title: 'A shared package', description: 'Server parts and functions' }),
	render: () => (
		<>
			<h1>A shared package</h1>
			<OrderNote order={7} />
			<OrderStatus />
		</>
	),
});
