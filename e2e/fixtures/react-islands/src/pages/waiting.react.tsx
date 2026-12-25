/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { InteractionIsland } from '../components/interaction-island.react.tsx';
import { VisibleIsland } from '../components/visible-island.react.tsx';

export default eco.page<object, ReactNode>({
	metadata: () => ({ title: 'waiting', description: 'waiting' }),
	render: () => (
		<main>
			<h1>waiting</h1>
			<InteractionIsland name="interaction" />
			<div style={{ height: '4000px' }} />
			<VisibleIsland name="visible" />
		</main>
	),
});
