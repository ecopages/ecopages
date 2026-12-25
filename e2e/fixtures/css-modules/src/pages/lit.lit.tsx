import { eco } from '@ecopages/core';
import type { TemplateResult } from 'lit';
import { html } from 'lit/static-html.js';
import { LitCard } from '@/components/card.lit';

export default eco.page<{}, TemplateResult>({
	dependencies: {
		components: [LitCard],
	},
	metadata: () => ({
		title: 'CSS Modules in Lit',
		description: 'A CSS Module in a Lit component that renders on the server.',
	}),
	render: () => html`<main>${eco.embed(LitCard, {})}</main>`,
});
