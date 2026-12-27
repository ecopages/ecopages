import { eco } from '@ecopages/core';
import { EcoEmbed } from '@ecopages/kitajs/eco-embed';
import { FirstExtra, SecondExtra } from '../components/extra-islands.react.tsx';
import { Island } from '../components/island.react.tsx';
import { ThirdExtra } from '../components/third-island.react.tsx';

/** Declares the islands of three modules, one more than `/some-islands/`, and shows them all. */
export default eco.page({
	dependencies: { components: [Island, FirstExtra, SecondExtra, ThirdExtra] },
	metadata: () => ({ title: 'all-islands', description: 'all-islands' }),
	render: () => (
		<>
			<EcoEmbed component={Island} props={{ name: 'all' }} />
			<EcoEmbed component={FirstExtra} props={{ name: 'all' }} />
			<EcoEmbed component={SecondExtra} props={{ name: 'all' }} />
			<EcoEmbed component={ThirdExtra} props={{ name: 'all' }} />
		</>
	),
});
