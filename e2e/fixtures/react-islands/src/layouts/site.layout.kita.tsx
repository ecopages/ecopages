import { eco } from '@ecopages/core';
import { EcoEmbed } from '@ecopages/kitajs/eco-embed';
import { Island } from '../components/island.react.tsx';

/** A Kita Layout with an island of its own that browser-router keeps from Page to Page. */
export const SiteLayout = eco.layout({
	dependencies: { components: [Island], scripts: ['./router.script.ts'] },
	render: ({ children }) => (
		<div>
			<header data-eco-persist="site-header">
				<EcoEmbed component={Island} props={{ name: 'kept' }} />
			</header>
			<main>{children as 'safe'}</main>
		</div>
	),
});
