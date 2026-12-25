import { eco } from '@ecopages/core';
import { Card } from '../components/card.react.tsx';

/** A Kita Page that gives a React Component children, so the islands inside it hydrate on their own. */
export default eco.page({
	dependencies: { components: [Card] },
	metadata: () => ({ title: 'card', description: 'card' }),
	render: () => (
		<Card>
			<p>from Kita</p>
		</Card>
	),
});
