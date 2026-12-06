/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import { useState, type ReactNode } from 'react';

function PackageViewCounter(): ReactNode {
	const [count, setCount] = useState(0);
	return (
		<button type="button" data-package-react-inc onClick={() => setCount((value) => value + 1)}>
			<span data-package-react-value>{count}</span>
		</button>
	);
}

/**
 * A React view a linked workspace package holds, which `app.ts` renders with `ctx.render`, so dev and a moved start
 * must build, load, link and hydrate it by its package key.
 */
export default eco.page<{}, ReactNode>({
	metadata: () => ({ title: 'Package React view', description: 'A React view of a linked workspace package.' }),
	render: () => (
		<main data-testid="page-package-react-view">
			<h1>package-react-view</h1>
			<PackageViewCounter />
		</main>
	),
});
