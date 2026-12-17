import type { JsxCustomElementAttributes } from '@ecopages/jsx';
import { RadiantElement, customElement } from '@ecopages/radiant';

declare module '@ecopages/jsx' {
	interface JsxCustomIntrinsicElements {
		'form-host': JsxCustomElementAttributes<HTMLElement>;
	}
}

/** A Radiant element the server renders, registered there through `ssr: true`. */
class FormHost extends RadiantElement {}

customElement('form-host')(FormHost);
