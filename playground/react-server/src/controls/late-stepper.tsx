import { eco } from '@ecopages/core';
import { useState, type ReactNode } from 'react';

function Counter() {
	const [count, setCount] = useState(0);
	return (
		<button type="button" data-testid="stepper-late" onClick={() => setCount((value) => value + 1)}>
			late: {count}
		</button>
	);
}

export const LateStepper = eco.component<object, ReactNode>({
	island: { 'on:interaction': 'mouseenter,focusin' },
	render: () => <Counter />,
});
