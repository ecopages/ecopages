import { eco } from '@ecopages/core';
import { CaseLayout } from '../layouts/case-layout';
import { StockReport } from '../parts/stock-report';

export default eco.page({
	cache: 'dynamic',
	layout: {
		component: CaseLayout,
		props: () => ({
			look: 'the box below is server HTML inside a hydrated page. Search the loaded scripts for DATABASE_MODULE_MARKER or "Delivery": neither the part nor the database module is there.',
		}),
	},
	metadata: () => ({ title: 'A server part', description: 'Server parts and functions' }),
	render: () => (
		<>
			<h1>A server part</h1>
			<StockReport productId="1" />
		</>
	),
});
