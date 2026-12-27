import { createSignal } from 'solid-js';

export function Counter(props: { name: string }) {
	const [count, setCount] = createSignal(0);
	return (
		<button type="button" data-testid={props.name} onClick={() => setCount(count() + 1)}>
			{props.name}: {count()}
		</button>
	);
}
