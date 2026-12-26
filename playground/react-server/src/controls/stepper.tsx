import { eco } from '@ecopages/core';
import { useState, type ReactNode } from 'react';

function Counter({ label }: { label: string }) {
	const [count, setCount] = useState(0);
	return (
		<button type="button" data-testid={`stepper-${label}`} onClick={() => setCount(count + 1)}>
			{label}: {count}
		</button>
	);
}

export const Stepper = eco.component<{ label: string }, ReactNode>({
	island: true,
	render: ({ label }) => <Counter label={label} />,
});
