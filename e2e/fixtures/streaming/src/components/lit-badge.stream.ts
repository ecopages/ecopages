import { eco } from '@ecopages/core';

export const LitBadge = eco.component({
	dependencies: {
		scripts: [{ src: './lit-badge.script.ts', ssr: true }],
	},
	render: () => '<lit-badge data-testid="lit-badge"></lit-badge>',
});
