/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { LoadIsland, NoIsland } from '../components/declared-islands.react.tsx';
import { IdleIsland } from '../components/idle-island.react.tsx';

export default eco.page<object, ReactNode>({
	metadata: () => ({ title: 'declared', description: 'declared' }),
	render: () => (
		<main>
			<h1>declared</h1>
			<LoadIsland name="load" />
			<NoIsland name="none" />
			<IdleIsland name="idle" />
		</main>
	),
});
