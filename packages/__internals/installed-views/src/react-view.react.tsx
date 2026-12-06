/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import { useState, type ReactNode } from 'react';

function InstalledViewCounter(): ReactNode {
	const [count, setCount] = useState(0);
	return (
		<button type="button" data-installed-react-inc onClick={() => setCount((value) => value + 1)}>
			<span data-installed-react-value>{count}</span>
		</button>
	);
}

/**
 * A React view of a package installed as a copy under `node_modules`, exported for the `import` condition only,
 * which `app.ts` renders with `ctx.render`, so dev and a moved start must compile, attribute, load and hydrate it.
 */
export default eco.page<{}, ReactNode>({
	metadata: () => ({ title: 'Installed React view', description: 'A React view of an installed package.' }),
	render: () => (
		<main data-testid="page-installed-react-view">
			<h1>installed-react-view</h1>
			<InstalledViewCounter />
		</main>
	),
});
