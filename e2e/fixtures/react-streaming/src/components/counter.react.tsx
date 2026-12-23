/** @jsxImportSource react */
import { useState } from 'react';

export function Counter({ name }: { name: string }) {
	const [count, setCount] = useState(0);
	return (
		<button type="button" data-testid={name} onClick={() => setCount(count + 1)}>
			{count}
		</button>
	);
}
