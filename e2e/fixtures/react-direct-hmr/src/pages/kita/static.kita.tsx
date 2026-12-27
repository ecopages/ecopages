/** @jsxImportSource @kitajs/html */
import { eco } from '@ecopages/core';
import { EcoEmbed } from '@ecopages/kitajs/eco-embed';
import { Panel } from '@/components/islands/panel';

export default eco.page({
	metadata: () => ({ title: 'Kita static', description: 'A React Component rendered as static HTML on a Kita Page' }),
	render: () => (
		<main>
			<EcoEmbed component={Panel} props={{}}>
				<span data-testid="kita-child">kita child</span>
			</EcoEmbed>
		</main>
	),
});
