import { eco } from '@ecopages/core';
import { Island } from './island.react.tsx';

/** A Kita Component that shows a React island, for a React Page. */
export const Box = eco.component<{ name: string }>({
	dependencies: { components: [Island] },
	render: ({ name }) => (
		<section>
			<Island name={`${name}-first`} />
			<Island name={`${name}-second`} />
		</section>
	),
});
