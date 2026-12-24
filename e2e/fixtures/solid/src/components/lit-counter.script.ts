import { html, LitElement } from 'lit';

export class LitCounterElement extends LitElement {
	static override properties = { name: { type: String }, count: { type: Number } };

	declare name: string;
	declare count: number;

	constructor() {
		super();
		this.name = '';
		this.count = 0;
	}

	override render() {
		return html`<button type="button" data-testid=${this.name} @click=${() => (this.count += 1)}>
			${this.name}: ${this.count}
		</button>`;
	}
}

if (!customElements.get('lit-counter')) customElements.define('lit-counter', LitCounterElement);
