/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { Box } from '../components/box.kita.tsx';

export default eco.page<object, ReactNode>({
	metadata: () => ({ title: 'react-next', description: 'react-next' }),
	render: () => (
		<main>
			<h1>react-next</h1>
			<Box name="react-next" />
			<a href="/react-page/">react-page</a>
		</main>
	),
});
