import { eco } from '@ecopages/core';
import { CaseLayout } from '../../layouts/case-layout';
import { OrderDetails } from '../../parts/order-details';

export default eco.page({
	cache: 'dynamic',
	stream: true,
	layout: {
		component: CaseLayout,
		props: () => ({ look: 'order 7 is shown, old-7 redirects to it, and any word is a 404.' }),
	},
	metadata: () => ({ title: 'An order', description: 'Server parts and functions' }),
	render: ({ params }) => <OrderDetails id={String(params?.id)} />,
});
