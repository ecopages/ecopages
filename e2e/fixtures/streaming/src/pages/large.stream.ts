import { eco } from '@ecopages/core';
import type { BoundaryContext } from '../../integration/streaming.serve.ts';

export default eco.page<BoundaryContext, string>({
	cache: 'dynamic',
	stream: true,
	metadata: () => ({ title: 'Large', description: 'Large' }),
	render: ({ boundary }) =>
		`<ul>${boundary(async () => {
			await new Promise((resolve) => setTimeout(resolve, 50));
			return Array.from({ length: 5000 }, (_, row) => `<li>${row}:${'x'.repeat(1000)}</li>`).join('');
		})}</ul><p data-testid="after-large">After the list</p>`,
});
