import { eco } from '@ecopages/core';
import { EcoEmbed } from '@ecopages/kitajs/eco-embed';
import { FirstExtra, SecondExtra } from '../components/extra-islands.react.tsx';
import { Island } from '../components/island.react.tsx';

/** Declares the islands of two modules and shows those of one. */
export default eco.page({
	dependencies: { components: [Island, FirstExtra, SecondExtra] },
	metadata: () => ({ title: 'some-islands', description: 'some-islands' }),
	render: () => <EcoEmbed component={Island} props={{ name: 'some' }} />,
});
