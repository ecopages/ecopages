/** @jsxImportSource @ecopages/jsx */
import { eco } from '@ecopages/core';
import { LazyForm } from '../components/lazy-form.eco';

export default eco.page({
	metadata: () => ({ title: 'Lazy custom element root', description: 'Lazy custom element root' }),
	dependencies: { components: [LazyForm] },
	render: () => (
		<main>
			<LazyForm />
		</main>
	),
});
