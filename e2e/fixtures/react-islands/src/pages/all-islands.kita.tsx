import { eco } from '@ecopages/core';
import { FirstExtra, SecondExtra } from '../components/extra-islands.react.tsx';
import { Island } from '../components/island.react.tsx';

/** Declares the islands of two modules and shows them all. */
export default eco.page({
	dependencies: { components: [Island, FirstExtra, SecondExtra] },
	metadata: () => ({ title: 'all-islands', description: 'all-islands' }),
	render: () => (
		<>
			<Island name="all" />
			<FirstExtra name="all" />
			<SecondExtra name="all" />
		</>
	),
});
