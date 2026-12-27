import { eco } from '@ecopages/core';

export default eco.page({
	metadata: () => ({ title: 'plain', description: 'plain' }),
	render: () => (
		<section>
			<h2>plain</h2>
			<a href="/declared/" data-testid="to-declared">
				Declared
			</a>
			<a href="/waiting/" data-testid="to-waiting">
				Waiting
			</a>
		</section>
	),
});
