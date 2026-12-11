/** @jsxImportSource @ecopages/jsx */
import { RadiantElement, customElement } from '@ecopages/radiant';

/** An element a package registers, which only a dynamic Page declares by package specifier. */
class DynamicProbe extends RadiantElement {
	override render() {
		return <span data-dynamic-probe="true">dynamic-probe</span>;
	}
}

customElement('dynamic-probe')(DynamicProbe);
