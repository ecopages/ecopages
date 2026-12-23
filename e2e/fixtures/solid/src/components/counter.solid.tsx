/** @jsxImportSource @solidjs/web */
import { createSignal } from 'solid-js';

export function Counter(props: { name: string; start?: number }) {
	const [count, setCount] = createSignal(props.start ?? 0);
	return (
		<button type="button" data-testid={props.name} onClick={() => setCount(count() + 1)}>
			{props.name}: {count()}
		</button>
	);
}
