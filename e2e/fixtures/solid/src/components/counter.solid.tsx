/** @jsxImportSource @solidjs/web */
import { eco } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';

export function Counter(props: { name: string; start?: number }) {
	const [count, setCount] = createSignal(props.start ?? 0);
	return (
		<button type="button" data-testid={props.name} onClick={() => setCount(count() + 1)}>
			{props.name}: {count()}
		</button>
	);
}

/** A Solid Component other Integrations render as an island. */
export const CounterIsland = eco.component<{ name: string; start?: number; children?: JSX.Element }, JSX.Element>({
	render: (props) => (
		<section>
			<Counter name={props.name} start={props.start} />
			{props.children}
		</section>
	),
});
