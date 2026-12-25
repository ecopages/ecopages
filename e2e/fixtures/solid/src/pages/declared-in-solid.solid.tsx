/** @jsxImportSource @solidjs/web */
import { eco } from '@ecopages/core';
import { EcoEmbed } from '@ecopages/solid/eco-embed';
import type { JSX } from '@solidjs/web';
import { Badge } from '../components/badge.kita.tsx';
import { Counter } from '../components/counter.solid.tsx';
import { InteractionIsland } from '../components/interaction-island.solid.tsx';
import { LoadIsland } from '../components/load-island.solid.tsx';
import { DeclaredLayout } from '../layouts/declared.layout.solid.tsx';

export default eco.page<object, JSX.Element>({
	layout: DeclaredLayout,
	dependencies: { components: [Badge, LoadIsland, InteractionIsland] },
	metadata: () => ({ title: 'Declared in Solid', description: 'Declared in Solid' }),
	render: () => (
		<section>
			<Counter name="in-page" />
			<LoadIsland name="load" />
			<InteractionIsland name="interaction" />
			<EcoEmbed component={Badge} props={{ label: 'around' }}>
				<LoadIsland name="load-in-kita" />
			</EcoEmbed>
		</section>
	),
});
