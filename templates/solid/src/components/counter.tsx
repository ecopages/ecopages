import { createSignal } from 'solid-js';
import './counter.css';

type CounterProps = {
	defaultValue?: number;
};

export function Counter(props: CounterProps) {
	const [count, setCount] = createSignal(() => props.defaultValue ?? 0);

	return (
		<div class="counter">
			<button
				onClick={() => setCount((value) => value - 1)}
				aria-label="Decrement"
				type="button"
				class="decrement"
			>
				-
			</button>
			<span>{count()}</span>
			<button
				onClick={() => setCount((value) => value + 1)}
				aria-label="Increment"
				type="button"
				class="increment"
			>
				+
			</button>
		</div>
	);
}
