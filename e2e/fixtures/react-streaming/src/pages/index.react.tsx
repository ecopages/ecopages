/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';

export default eco.page<object, ReactNode>({
	metadata: () => ({ title: 'Index', description: 'Index' }),
	render: () => (
		<a href="/report/" data-testid="nav-report">
			Report
		</a>
	),
});
