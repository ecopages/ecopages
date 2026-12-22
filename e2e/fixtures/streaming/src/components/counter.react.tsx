/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import { useState, type ReactNode } from 'react';

export const Counter = eco.component<{}, ReactNode>({
	render: () => {
		const [count, setCount] = useState(0);
		return (
			<button type="button" data-testid="counter" onClick={() => setCount((value) => value + 1)}>
				React {count}
			</button>
		);
	},
});
