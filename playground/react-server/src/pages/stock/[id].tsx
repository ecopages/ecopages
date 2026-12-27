import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { CaseLayout } from '../../layouts/case-layout';
import { StockReport } from '../../parts/stock-report';

export default eco.page<{ id: string }, ReactNode>({
	cache: 'dynamic',
	layout: {
		component: CaseLayout,
		props: () => ({
			look: 'click the products. The page does not reload, the counter keeps its number, and each box is the HTML the server rendered for that product.',
		}),
	},
	metadata: ({ params }) => ({ title: `Product ${params.id}`, description: 'Server parts and functions' }),
	props: async ({ params }) => ({ id: String(params.id) }),
	render: ({ id }) => (
		<>
			<h1>Product {id}</h1>
			<p>
				{['1', '2', '3'].map((other) => (
					<a key={other} href={`/stock/${other}/`} data-testid={`product-${other}`}>
						Product {other}{' '}
					</a>
				))}
			</p>
			<StockReport productId={id} limit={20} />
		</>
	),
});
