import { html, LitElement } from 'lit';

class LitBadge extends LitElement {
	static override properties = { clicks: { state: true } };

	declare clicks: number;

	constructor() {
		super();
		this.clicks = 0;
	}

	override render() {
		return html`<button type="button" @click=${() => (this.clicks += 1)}>Lit ${this.clicks}</button>`;
	}
}

if (!customElements.get('lit-badge')) customElements.define('lit-badge', LitBadge);
