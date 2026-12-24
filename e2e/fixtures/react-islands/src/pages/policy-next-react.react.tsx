/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { Box } from '../components/box.kita.tsx';
import { contentSecurityPolicy } from '../lib/content-security-policy.ts';

export default eco.page<object, ReactNode>({
	cache: 'dynamic',
	middleware: [contentSecurityPolicy],
	dependencies: {
		stylesheets: ['./policy-next.css'],
		scripts: ['./policy-next.script.ts', { content: "document.documentElement.dataset.inline = 'policy-next';" }],
	},
	metadata: () => ({ title: 'policy-next-react', description: 'policy-next-react' }),
	render: ({ query }) => (
		<main>
			<h1>policy-next</h1>
			<Box name="policy-next" />
			<a href={`/policy-react/?policy=${query?.policy ?? 'strict-dynamic'}`}>policy</a>
		</main>
	),
});
