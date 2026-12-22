/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { KitaBadge } from '../components/kita-badge.kita.tsx';
import { MixedContent } from '../components/mixed-content.react.tsx';
import { InnerLayout } from '../layouts/inner.layout.react.tsx';
import { OuterLayout } from '../layouts/outer.layout.react.tsx';

export default eco.page<object, ReactNode>({
	layout: [OuterLayout, InnerLayout],
	cache: 'dynamic',
	stream: true,
	dependencies: { components: [KitaBadge] },
	metadata: () => ({ title: 'mixed', description: 'mixed' }),
	render: ({ query }) => <MixedContent query={query} />,
});
