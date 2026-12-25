/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import { useState, type ReactNode } from 'react';

export const ReactCounter = eco.component<{ name: string }, ReactNode>({
	render: ({ name }) => {
		const [count, setCount] = useState(0);
		return (
			<button type="button" data-testid={name} onClick={() => setCount(count + 1)}>
				{name}: {count}
			</button>
		);
	},
});
