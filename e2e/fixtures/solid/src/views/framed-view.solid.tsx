/** @jsxImportSource @solidjs/web */
import { eco } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { Framed } from '../components/framed.solid.tsx';

export const FramedView = eco.page<object, JSX.Element>({
	dependencies: { components: [Framed] },
	render: () => (
		<main>
			<Framed />
		</main>
	),
});
