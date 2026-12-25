/** @jsxImportSource @solidjs/web */
import { eco } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { Framed } from '../components/framed.solid.tsx';

export default eco.page<object, JSX.Element>({
	cache: 'dynamic',
	dependencies: { components: [Framed] },
	metadata: () => ({ title: 'Framed', description: 'A React Component two modules below the Page' }),
	render: () => (
		<main>
			<Framed />
		</main>
	),
});
