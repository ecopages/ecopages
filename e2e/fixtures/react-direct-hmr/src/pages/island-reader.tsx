import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { IslandCounter } from '@/components/islands/island-counter';

export default eco.page<{}, ReactNode>({
	metadata: () => ({ title: 'Island reader', description: 'A React Page that shows a component of a Kita island' }),
	render: () => <IslandCounter />,
});
