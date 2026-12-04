import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { LabeledClicker } from '@/components/labeled-clicker';

export default eco.page<{}, ReactNode>({
	metadata: () => ({ title: 'Other', description: 'A second React Page that shares a component' }),
	render: () => (
		<main data-testid="other-page">
			<h1>Other</h1>
			<LabeledClicker />
		</main>
	),
});
