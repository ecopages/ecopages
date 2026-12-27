/** @jsxImportSource @kitajs/html */
import { eco } from '@ecopages/core';
import { EcoEmbed } from '@ecopages/kitajs/eco-embed';
import { MixedCounter } from '@/components/islands/mixed-counter';
import { Panel } from '@/components/islands/panel';

export default eco.page({
	metadata: () => ({ title: 'Kita mixed', description: 'A Kita Page with a React island and static React HTML' }),
	render: () => (
		<main>
			<EcoEmbed component={MixedCounter} props={{}} />
			<EcoEmbed component={Panel} props={{}}>
				<span data-testid="kita-child">kita child</span>
			</EcoEmbed>
		</main>
	),
});
