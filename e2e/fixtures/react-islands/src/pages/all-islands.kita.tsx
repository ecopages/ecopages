import { eco } from '@ecopages/core';
import { FirstExtra, SecondExtra } from '../components/extra-islands.react.tsx';
import { Island } from '../components/island.react.tsx';
import { ThirdExtra } from '../components/third-island.react.tsx';

/** Declares the islands of three modules, one more than `/some-islands/`, and shows them all. */
export default eco.page({
	dependencies: { components: [Island, FirstExtra, SecondExtra, ThirdExtra] },
	metadata: () => ({ title: 'all-islands', description: 'all-islands' }),
	render: () => (
		<>
			<Island name="all" />
			<FirstExtra name="all" />
			<SecondExtra name="all" />
			<ThirdExtra name="all" />
		</>
	),
});
