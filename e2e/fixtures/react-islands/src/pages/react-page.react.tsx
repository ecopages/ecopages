/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { Box } from '../components/box.kita.tsx';

export default eco.page<object, ReactNode>({
	metadata: () => ({ title: 'react-page', description: 'react-page' }),
	render: () => (
		<main>
			<h1>react-page</h1>
			<Box name="react-page" />
			<a href="/react-next/">react-next</a>
		</main>
	),
});
