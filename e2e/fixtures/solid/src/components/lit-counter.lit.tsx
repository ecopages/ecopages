import { eco, type EcoPagesElement } from '@ecopages/core';
import { html } from 'lit';

export const LitCounter = eco.component<{ name: string }, EcoPagesElement>({
	dependencies: { scripts: [{ src: './lit-counter.script.ts', ssr: true }] },
	render: ({ name }) => html`<lit-counter name=${name}></lit-counter>` as unknown as EcoPagesElement,
});
