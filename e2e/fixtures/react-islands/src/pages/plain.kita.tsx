import { eco } from '@ecopages/core';

/** A Page with browser-router and no island. */
export default eco.page({
	dependencies: { scripts: ['../layouts/router.script.ts'] },
	metadata: () => ({ title: 'plain', description: 'plain' }),
	render: () => (
		<main>
			<h1>plain</h1>
			<a href="/ids/">ids</a>
		</main>
	),
});
