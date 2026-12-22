import { eco } from '@ecopages/core';
import { Counter } from '../components/counter.react.tsx';
import { LitBadge } from '../components/lit-badge.stream.ts';
import { BaseLayout } from '../layouts/base.layout.stream.ts';
import type { BoundaryContext } from '../../integration/streaming.serve.ts';
import { waitFor } from '../lib/gates.ts';

export default eco.page<BoundaryContext, string>({
	layout: BaseLayout,
	cache: 'dynamic',
	stream: true,
	dependencies: { components: [LitBadge, Counter] },
	metadata: () => ({ title: 'Islands', description: 'Islands' }),
	render: ({ boundary, query }) =>
		`<h1>Islands</h1>${boundary(async () => {
			await waitFor(query?.gate, 'islands');
			return `${String(LitBadge({}))}${String(Counter({}))}`;
		})}`,
});
