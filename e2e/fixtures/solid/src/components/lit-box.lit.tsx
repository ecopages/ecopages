import { eco, type EcoPagesElement } from '@ecopages/core';
import { html } from 'lit';

export const LitBox = eco.component<{ children?: unknown }, EcoPagesElement>({
	render: ({ children }) => html`<div data-testid="box">${children}</div>` as unknown as EcoPagesElement,
});
