import { eco } from '@ecopages/core';
import { useState, type ReactNode } from 'react';

function Button() {
	const [count, setCount] = useState(0);
	return (
		<button type="button" data-testid="opener" onClick={() => setCount(count + 1)}>
			clicked {count}
		</button>
	);
}

/** A Component whose lazy script loads on the first click, around state React hydrates. */
export const Opener = eco.component<Record<string, never>, ReactNode>({
	dependencies: { scripts: [{ src: './opener.script.ts', lazy: { 'on:interaction': 'click' } }] },
	render: () => <Button />,
});
