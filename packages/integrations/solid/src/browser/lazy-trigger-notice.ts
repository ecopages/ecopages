import type { EcoBeforeSwapEvent } from '@ecopages/core/client';
import { reportMissingLazyTriggers } from '@ecopages/core/dev-client';
import { ROOT_KIND_ATTRIBUTE, ROOT_TAG } from '../root/root-element.ts';
import { FOREIGN_SUBTREE_TAG } from '../solid-internals/foreign-subtree-tag.ts';

/** The triggers Solid renders in its Page of `source`; a Foreign Subtree keeps the elements of the server. */
function findSolidTriggers(source: Document): Element[] {
	const triggers = source.querySelectorAll(`${ROOT_TAG}[${ROOT_KIND_ATTRIBUTE}="page"] [data-eco-trigger]`);
	return Array.from(triggers).filter((element) => !element.closest(FOREIGN_SUBTREE_TAG));
}

/**
 * Warns of the lazy scripts each client navigation leaves out.
 *
 * @remarks
 * Only a Page that Solid renders inside a Layout that stays leaves its server HTML in the fetched document. A Page
 * that takes the place of the whole root moves out of it, with its triggers.
 */
export function reportLazyTriggersOnNavigation(): void {
	let next: Document | undefined;
	document.addEventListener('eco:before-swap', (event) => {
		next = (event as CustomEvent<EcoBeforeSwapEvent>).detail.newDocument;
	});
	document.addEventListener('eco:after-swap', () => {
		if (!next) return;
		reportMissingLazyTriggers(findSolidTriggers(next), next, {
			framework: 'Solid',
			importPlace: '"onSettled" of the Component',
		});
		next = undefined;
	});
}
