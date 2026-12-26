import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { Opener } from '@/components/opener';

export default eco.page<Record<string, never>, ReactNode>({
	metadata: () => ({ title: 'Lazy script', description: 'Lazy script' }),
	dependencies: { components: [Opener] },
	render: () => (
		<main data-testid="page">
			<Opener />
		</main>
	),
});
