/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { Box } from '../components/box.kita.tsx';
import { contentSecurityPolicy } from '../lib/content-security-policy.ts';

export default eco.page<object, ReactNode>({
	cache: 'dynamic',
	middleware: [contentSecurityPolicy],
	dependencies: {
		stylesheets: ['./policy.css'],
		scripts: ['./policy.script.ts', { content: "document.documentElement.dataset.inline = 'policy';" }],
	},
	metadata: () => ({ title: 'policy-react', description: 'policy-react' }),
	render: ({ query }) => (
		<main>
			<h1>policy</h1>
			<Box name="policy" />
			<a href={`/policy-next-react/?policy=${query?.policy ?? 'strict-dynamic'}`}>policy-next</a>
		</main>
	),
});
