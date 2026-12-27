import { eco } from '@ecopages/core';
import { EcoEmbed } from '@ecopages/kitajs/eco-embed';
import { Island } from '../components/island.react.tsx';
import { SiteLayout } from '../layouts/site.layout.kita.tsx';
import { contentSecurityPolicy } from '../lib/content-security-policy.ts';
import './policy.css';

export default eco.page({
	cache: 'dynamic',
	middleware: [contentSecurityPolicy],
	layout: SiteLayout,
	dependencies: {
		components: [Island],
		scripts: ['./policy.script.ts', { content: "document.documentElement.dataset.inline = 'policy';" }],
	},
	metadata: () => ({ title: 'policy', description: 'policy' }),
	render: ({ query }) => (
		<>
			<h1>policy</h1>
			<EcoEmbed component={Island} props={{ name: 'policy-island' }} />
			<a href={`/policy-next/?policy=${query?.policy ?? 'strict-dynamic'}`}>policy-next</a>
			<a href="/ids/">ids</a>
		</>
	),
});
