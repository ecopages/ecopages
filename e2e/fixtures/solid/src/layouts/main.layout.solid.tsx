/** @jsxImportSource @solidjs/web */
import { eco } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { Counter } from '../components/counter.solid.tsx';

export const MainLayout = eco.layout<JSX.Element>({
	render: (props) => (
		<main>
			<Counter name="layout-counter" />
			{props.children}
		</main>
	),
});
