import { eco } from '@ecopages/core';
import { EcoEmbed } from '@ecopages/kitajs/eco-embed';
import { WaitingCard } from '../components/waiting-card.react.tsx';

export default eco.page({
	dependencies: { components: [WaitingCard] },
	metadata: () => ({ title: 'waiting-card', description: 'waiting-card' }),
	render: () => <EcoEmbed component={WaitingCard} props={{}} />,
});
