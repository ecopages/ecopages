import { useState } from 'react';

export function Counter({ label }: { label: string }) {
	const [count, setCount] = useState(0);
	return (
		<button type="button" data-counter-label={label} onClick={() => setCount(count + 1)}>
			{label} {count}
		</button>
	);
}
