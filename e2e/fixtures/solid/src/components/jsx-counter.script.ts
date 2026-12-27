import { onEvent, onUpdated, RadiantElement, ref } from '@ecopages/radiant';
import { customElement } from '@ecopages/radiant/decorators/custom-element';
import { prop } from '@ecopages/radiant/decorators/prop';

@customElement('jsx-counter')
export class JsxCounterElement extends RadiantElement {
	@prop({ type: Number, reflect: true, defaultValue: 0 }) declare count: number;
	@ref('button') declare button: HTMLElement;

	@onEvent({ ref: 'button', type: 'click' })
	increment() {
		this.count++;
	}

	@onUpdated('count')
	show() {
		this.button.textContent = `${this.button.dataset.testid}: ${this.count}`;
	}
}
