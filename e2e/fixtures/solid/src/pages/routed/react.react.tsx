/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import { type ReactNode, useState } from 'react';

function Count() {
	const [count, setCount] = useState(0);
	return (
		<button type="button" data-testid="react-page" onClick={() => setCount(count + 1)}>
			react-page: {count}
		</button>
	);
}

export default eco.page<object, ReactNode>({
	cache: 'dynamic',
	metadata: () => ({ title: 'Routed react', description: 'Routed react' }),
	render: () => (
		<main>
			<Count />
			<a href="/routed/a/">a</a>
		</main>
	),
});
