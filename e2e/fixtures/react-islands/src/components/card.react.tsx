/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { LoadIsland } from './declared-islands.react.tsx';
import { InteractionIsland } from './interaction-island.react.tsx';

/** A React Component around two declared islands, which hydrates as a whole only when it gets no children. */
export const Card = eco.component<{ children?: ReactNode }, ReactNode>({
	dependencies: { components: [LoadIsland, InteractionIsland] },
	render: ({ children }) => (
		<section>
			<LoadIsland name="card-load" />
			<InteractionIsland name="card-interaction" />
			{children}
		</section>
	),
});
