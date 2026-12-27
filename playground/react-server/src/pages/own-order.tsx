import { eco } from '@ecopages/core';
import { SignIn } from '../controls/sign-in';
import { CaseLayout } from '../layouts/case-layout';
import { OrderPanel } from '../parts/order-panel';

export default eco.page({
	cache: 'dynamic',
	layout: {
		component: CaseLayout,
		props: () => ({
			look: 'Refresh answers 401 until you sign in. Then it packs one more of your own order, and answers 404 for the order of the other person: the guard lets both people in, and the check compares the owner.',
		}),
	},
	metadata: () => ({ title: 'A refresh of your own order', description: 'Server parts and functions' }),
	render: () => (
		<>
			<h1>A refresh of your own order</h1>
			<p>
				This page shows both orders on purpose. <code>refresh.check</code> guards calls from the browser and
				never runs for a Page, which decides itself what it renders.
			</p>
			<SignIn />
			<OrderPanel orderId="7" />
			<OrderPanel orderId="8" />
		</>
	),
});
