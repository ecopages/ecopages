/** @jsxImportSource @ecopages/jsx */
import { RadiantElement, customElement } from '@ecopages/radiant';

/** An element a package registers, which a Page declares by package specifier in `dependencies.scripts`. */
class PackageProbe extends RadiantElement {
	override render() {
		return <span data-package-probe="true">package-probe</span>;
	}
}

customElement('package-probe')(PackageProbe);
