import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { StockList, type StockListProps } from '../../controls/stock-list';
import { db } from '../../data/db';

export default eco.page<StockListProps, ReactNode>({
	cache: 'dynamic',
	stream: true,
	metadata: () => ({ title: 'Compare', description: 'Server parts and functions' }),
	props: async () => ({ product: (await db.product('2'))! }),
	render: ({ product }) => <StockList product={product} control />,
});
