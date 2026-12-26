import { eco } from '@ecopages/core';
import { EcoEmbed } from '@ecopages/kitajs/eco-embed';
import { Card } from '../components/card.react.tsx';

/** A Kita Page that gives a React Component children, so the islands inside it hydrate on their own. */
export default eco.page({
	dependencies: { components: [Card] },
	metadata: () => ({ title: 'card', description: 'card' }),
	render: () => (
		<EcoEmbed component={Card} props={{}}>
			<p>from Kita</p>
		</EcoEmbed>
	),
});
