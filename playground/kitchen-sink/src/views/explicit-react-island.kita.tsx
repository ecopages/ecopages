import { eco } from '@ecopages/core';
import { EcoEmbed } from '@ecopages/kitajs/eco-embed';
import { ReactCounter } from '@/components/react-counter.react';

export default eco.page({
	metadata: () => ({
		title: 'Explicit React island',
		description: 'A Kita explicit view that renders a React counter island.',
	}),
	render: () => (
		<section data-testid="page-explicit-react-island">
			<EcoEmbed component={ReactCounter} props={{}} />
		</section>
	),
});
