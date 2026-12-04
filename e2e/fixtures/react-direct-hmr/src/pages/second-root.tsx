import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { Clicker } from '@/components/clicker';
import { SecondRoot } from '@/components/second-root';

export default eco.page<{}, ReactNode>({
	metadata: () => ({ title: 'Second root', description: 'A React Page beside a second React root' }),
	render: () => (
		<main data-testid="second-root-page">
			<h1>Second root</h1>
			<Clicker />
			<SecondRoot />
		</main>
	),
});
