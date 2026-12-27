import { eco } from '@ecopages/core';
import { EcoEmbed } from '@ecopages/kitajs/eco-embed';
import { Island } from '../components/island.react.tsx';
import { SiteLayout } from '../layouts/site.layout.kita.tsx';
import { contentSecurityPolicy } from '../lib/content-security-policy.ts';
import './policy-next.css';

export default eco.page({
	cache: 'dynamic',
	middleware: [contentSecurityPolicy],
	layout: SiteLayout,
	dependencies: {
		components: [Island],
		scripts: ['./policy-next.script.ts', { content: "document.documentElement.dataset.inline = 'policy-next';" }],
	},
	metadata: () => ({ title: 'policy-next', description: 'policy-next' }),
	render: ({ query }) => (
		<>
			<h1>policy-next</h1>
			<EcoEmbed component={Island} props={{ name: 'policy-next-island' }} />
			<a href={`/policy/?policy=${query?.policy ?? 'strict-dynamic'}`}>policy</a>
			<a href="/ids/">ids</a>
		</>
	),
});
