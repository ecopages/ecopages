/** @jsxImportSource @solidjs/web */
import { eco } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { InteractionIsland } from '../components/interaction-island.solid.tsx';
import { VisibleIsland } from '../components/visible-island.solid.tsx';

export const WaitingLayout = eco.layout<JSX.Element>({
	dependencies: { components: [InteractionIsland, VisibleIsland] },
	render: (props) => (
		<main>
			<InteractionIsland name="interaction" />
			{props.children}
			<div style={{ height: '4000px' }} />
			<VisibleIsland name="visible" />
		</main>
	),
});
