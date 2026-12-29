/** @jsxImportSource @solidjs/web */
import { eco } from '@ecopages/core';
import { lazy, Loading } from 'solid-js';

const Counter = lazy(() => import('./partial-solid-counter.solid.tsx'));

export const PartialSolid = eco.component({
	island: true,
	render: () => (
		<Loading>
			<Counter />
		</Loading>
	),
});
