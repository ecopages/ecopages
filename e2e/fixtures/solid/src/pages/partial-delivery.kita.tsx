import { eco } from '@ecopages/core';

export default eco.page({
	dependencies: { scripts: ['./partial-delivery.script.ts'] },
	render: () => (
		<main>
			<button type="button" data-load-partial="/partial-delivery/react">
				Load React
			</button>
			<button type="button" data-load-partial="/partial-delivery/solid">
				Load Solid
			</button>
			<button type="button" data-load-partial="/partial-delivery/lit">
				Load Lit
			</button>
			<button type="button" data-load-partial="/partial-delivery/html">
				Load HTML
			</button>
			<section data-testid="partial-target"></section>
		</main>
	),
});
