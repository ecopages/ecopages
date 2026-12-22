/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { Report } from '../components/report.react.tsx';

export default eco.page<object, ReactNode>({
	cache: 'dynamic',
	stream: true,
	metadata: () => ({ title: 'report', description: 'report' }),
	render: ({ query }) => <Report query={query} />,
});
