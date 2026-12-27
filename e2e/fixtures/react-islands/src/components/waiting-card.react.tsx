/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { LoadIsland } from './declared-islands.react.tsx';

/** An island that waits, around one that does not: both are one root. */
export const WaitingCard = eco.component<object, ReactNode>({
	island: { 'on:interaction': 'mouseenter' },
	dependencies: { components: [LoadIsland] },
	render: () => (
		<section data-testid="waiting-card">
			<LoadIsland name="card-in-place" />
		</section>
	),
});
