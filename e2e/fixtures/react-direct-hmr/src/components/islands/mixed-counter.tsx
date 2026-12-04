import { eco } from '@ecopages/core';
import { useState, type ReactNode } from 'react';

export const MixedCounter = eco.component<{}, ReactNode>({
	render: () => {
		const [count, setCount] = useState(0);
		return (
			<button type="button" data-testid="mixed-counter" onClick={() => setCount(count + 1)}>
				Mixed {count}
			</button>
		);
	},
});
