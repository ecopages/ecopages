/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { DroppedContent } from '../components/dropped-content.react.tsx';
import { FailingBadge } from '../components/failing-badge.kita.tsx';

export default eco.page<object, ReactNode>({
	cache: 'dynamic',
	stream: true,
	dependencies: { components: [FailingBadge] },
	metadata: () => ({ title: 'dropped', description: 'dropped' }),
	render: ({ query }) => <DroppedContent query={query} />,
});
