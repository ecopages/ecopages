/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import { useState, type ReactNode } from 'react';

function Toggle({ name }: { name: string }) {
	const [count, setCount] = useState(0);
	return (
		<button type="button" data-testid={name} onClick={() => setCount(count + 1)}>
			{count}
		</button>
	);
}

/** Two islands of one module. */
export const FirstExtra = eco.component<{ name: string }, ReactNode>({
	render: ({ name }) => <Toggle name={`${name}-first-extra`} />,
});

export const SecondExtra = eco.component<{ name: string }, ReactNode>({
	render: ({ name }) => <Toggle name={`${name}-second-extra`} />,
});
