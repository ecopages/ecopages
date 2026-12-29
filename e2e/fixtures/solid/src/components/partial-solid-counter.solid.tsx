/** @jsxImportSource @solidjs/web */
import { createSignal } from 'solid-js';

export default function PartialSolidCounter() {
	const [count, setCount] = createSignal(0);
	return (
		<button type="button" data-testid="partial-solid-counter" onClick={() => setCount(count() + 1)}>
			partial-solid-counter: {count()}
		</button>
	);
}
