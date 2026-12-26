/** @jsxImportSource @solidjs/web */
import { eco } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { Counter } from './counter.solid.tsx';

export const VisibleIsland = eco.component<{ name: string }, JSX.Element>({
	island: { 'on:visible': true },
	render: (props) => (
		<p>
			<Counter name={props.name} />
		</p>
	),
});
