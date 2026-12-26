/** @jsxImportSource @solidjs/web */
import { eco } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { Counter } from '../components/counter.solid.tsx';

export default eco.page<object, JSX.Element>({
	metadata: () => ({ title: 'No island', description: 'No island' }),
	render: () => (
		<main>
			<Counter name="alone" />
		</main>
	),
});
