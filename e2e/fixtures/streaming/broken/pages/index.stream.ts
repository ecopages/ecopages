import { eco } from '@ecopages/core';
import type { BoundaryContext } from '../../integration/streaming.serve.ts';

export default eco.page<BoundaryContext, string>({
	metadata: () => ({ title: 'Broken', description: 'Broken' }),
	render: ({ boundary }) =>
		boundary(async () => {
			throw new Error('the report data is missing');
		}),
});
