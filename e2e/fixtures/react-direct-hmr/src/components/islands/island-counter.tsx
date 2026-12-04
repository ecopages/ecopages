import { eco } from '@ecopages/core';
import { useState, type ReactNode } from 'react';

export const IslandCounter = eco.component<{}, ReactNode>({
	render: () => {
		const [count, setCount] = useState(0);
		return (
			<button type="button" data-testid="island-counter" onClick={() => setCount(count + 1)}>
				Count {count}
			</button>
		);
	},
});
