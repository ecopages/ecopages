/** @jsxImportSource @solidjs/web */
import { eco } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { Counter } from '../components/counter.solid.tsx';
import { LoadIsland } from '../components/load-island.solid.tsx';

export const DeclaredLayout = eco.layout<JSX.Element>({
	dependencies: { components: [LoadIsland] },
	render: (props) => (
		<main>
			<Counter name="static-in-layout" />
			<LoadIsland name="load-in-layout" />
			{props.children}
		</main>
	),
});
