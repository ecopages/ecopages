import { listLazyScripts, reportMissingLazyTriggers as reportMissing } from '@ecopages/core/dev-client';
import { findReactTriggers } from './lazy-triggers.ts';
import { getPageState } from './page-runtime.ts';

/** Warns of the lazy scripts lost to a hydration mismatch, after which React created new elements. */
export function reportReplacedLazyTriggers(triggerIds: string[]): void {
	console.warn(
		`[ecopages] These lazy scripts do not load, because the server HTML of their Components did not match and React rendered it again: ${listLazyScripts(triggerIds, document)}. Fix the hydration error reported above.`,
	);
}

/** Warns of the lazy scripts of the Page that a client navigation left out. */
export function reportMissingLazyTriggers(): void {
	const serverDocument = getPageState()?.document;
	if (!serverDocument) return;
	reportMissing(findReactTriggers(serverDocument), serverDocument, {
		framework: 'React',
		importPlace: 'an effect of the Component',
	});
}
