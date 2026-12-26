/** @jsxImportSource @solidjs/web */
import { eco } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { Counter } from './counter.solid.tsx';

export const InteractionIsland = eco.component<{ name: string }, JSX.Element>({
	island: { 'on:interaction': 'mouseenter' },
	render: (props) => (
		<p>
			<Counter name={props.name} />
		</p>
	),
});
