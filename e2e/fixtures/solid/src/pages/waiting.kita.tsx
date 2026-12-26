import { eco } from '@ecopages/core';
import { WaitingLayout } from '../layouts/waiting.layout.solid.tsx';

export default eco.page({
	layout: WaitingLayout,
	metadata: () => ({ title: 'waiting', description: 'waiting' }),
	render: () => (
		<section>
			<h2>waiting</h2>
			<a href="/declared/" data-testid="to-declared">
				Declared
			</a>
			<a href="/waiting/" data-testid="to-waiting">
				Waiting
			</a>
		</section>
	),
});
