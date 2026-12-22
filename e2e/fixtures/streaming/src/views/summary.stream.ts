import { eco } from '@ecopages/core';
import type { BoundaryContext } from '../../integration/streaming.serve.ts';

export default eco.page<BoundaryContext, string>({
	stream: true,
	dependencies: { stylesheets: ['./summary.css'] },
	metadata: () => ({ title: 'Summary', description: 'Summary' }),
	render: ({ boundary }) =>
		`<h1 class="summary">Summary</h1>${boundary(async () => '<p data-testid="summary">Summary content</p>', {
			fallback: '<p>Loading summary</p>',
		})}`,
});
