import { eco } from '@ecopages/core';
import { DeclaredLayout } from '../layouts/declared.layout.solid.tsx';

export default eco.page({
	layout: DeclaredLayout,
	metadata: () => ({ title: 'declared', description: 'declared' }),
	render: () => (
		<section>
			<h2>declared</h2>
			<a href="/declared/" data-testid="to-declared">
				Declared
			</a>
			<a href="/waiting/" data-testid="to-waiting">
				Waiting
			</a>
		</section>
	),
});
