import { eco } from '@ecopages/core';
import type { BoundaryContext } from '../../integration/streaming.serve.ts';
import { contentSecurityPolicy } from '../lib/content-security-policy.ts';
import { waitFor } from '../lib/gates.ts';

export default eco.page<BoundaryContext, string>({
	cache: 'dynamic',
	stream: true,
	middleware: [contentSecurityPolicy],
	metadata: () => ({ title: 'Nonce', description: 'Nonce' }),
	render: ({ boundary, query }) =>
		`<h1>Nonce</h1>${boundary(async () => {
			await waitFor(query?.gate, 'nonce');
			return '<p data-testid="nonce-content">Nonce content</p>';
		})}`,
});
