import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { SharedText } from '@/components/shared-text';

export default eco.page<{}, ReactNode>({
	dependencies: { scripts: ['../components/shared-text.script.ts'] },
	metadata: () => ({ title: 'Shared text', description: 'A Component and a script that read one module' }),
	render: () => (
		<main>
			<SharedText />
		</main>
	),
});
