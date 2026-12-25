import { eco } from '@ecopages/core';
import { EcoEmbed } from '@ecopages/kitajs/eco-embed';
import { LinkIsland } from '../components/link-island.react.tsx';
import { VisibleIsland } from '../components/visible-island.react.tsx';
import { SiteLayout } from '../layouts/site.layout.kita.tsx';

export default eco.page({
	layout: SiteLayout,
	dependencies: { components: [LinkIsland, VisibleIsland] },
	metadata: () => ({ title: 'late-links', description: 'late-links' }),
	render: () => (
		<>
			<h1>late-links</h1>
			<div data-eco-persist="late-links">
				<EcoEmbed component={LinkIsland} props={{ name: 'links' }} />
			</div>
			<div style="height: 4000px"></div>
			<EcoEmbed component={VisibleIsland} props={{ name: 'far' }} />
		</>
	),
});
