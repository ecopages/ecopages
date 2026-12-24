import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { IslandBox } from '@/components/island-box.kita';
import { ISLAND_LABEL } from '@/components/islands/labeled-island';

export default eco.page<{}, ReactNode>({
	metadata: () => ({ title: 'Island label', description: 'A React Page that prints a constant of an island on it' }),
	render: () => (
		<main>
			<p data-testid="page-label">{ISLAND_LABEL}</p>
			<IslandBox />
		</main>
	),
});
