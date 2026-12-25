import { eco } from '@ecopages/core';
import { WaitingCard } from '../components/waiting-card.react.tsx';

export default eco.page({
	dependencies: { components: [WaitingCard] },
	metadata: () => ({ title: 'waiting-card', description: 'waiting-card' }),
	render: () => <WaitingCard />,
});
