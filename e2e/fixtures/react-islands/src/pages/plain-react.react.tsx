/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';

/** A React Page with no island. */
export default eco.page<object, ReactNode>({
	metadata: () => ({ title: 'plain-react', description: 'plain-react' }),
	render: () => (
		<main>
			<h1>plain-react</h1>
			<a href="/react-page/">react-page</a>
		</main>
	),
});
