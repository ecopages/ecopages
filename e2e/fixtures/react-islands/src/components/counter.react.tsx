/** @jsxImportSource react */
import { useEffect, useState } from 'react';

export type CounterProps = { name: string };

/** Counts its clicks, and in `data-mounts` how often it mounted. */
export function Counter({ name }: CounterProps) {
	const [count, setCount] = useState(0);
	const [mounts, setMounts] = useState(0);
	useEffect(() => setMounts((value) => value + 1), []);
	return (
		<button type="button" data-testid={name} data-mounts={mounts} onClick={() => setCount((value) => value + 1)}>
			{count}
		</button>
	);
}
