import { findReactTriggers } from './lazy-triggers.ts';
import { getPageState } from './page-runtime.ts';

type TriggerMap = Record<string, Record<string, { scripts?: string[] }>>;

function readTriggerMap(source: Document): TriggerMap {
	const script = source.querySelector('script[type="ecopages/global-injector-map"]');
	return JSON.parse(script?.textContent || '{}') as TriggerMap;
}

function listScripts(triggerIds: Iterable<string>, source: Document): string {
	const triggers = readTriggerMap(source);
	const scripts = [...triggerIds].flatMap((id) =>
		Object.values(triggers[id] ?? {}).flatMap((rule) => rule.scripts ?? []),
	);
	return [...new Set(scripts)].join(', ');
}

/** Warns of the lazy scripts lost to a hydration mismatch, after which React created new elements. */
export function reportReplacedLazyTriggers(triggerIds: string[]): void {
	console.warn(
		`[ecopages] These lazy scripts do not load, because the server HTML of their Components did not match and React rendered it again: ${listScripts(triggerIds, document)}. Fix the hydration error reported above.`,
	);
}

/**
 * Warns of the lazy scripts a client navigation leaves out, in development.
 *
 * @remarks
 * After a client navigation React creates the elements of the new Page, and it does not know their triggers, which only
 * the server render has. The server document of the Page tells which ones are missing. A Layout that stays keeps its
 * elements, and so its triggers.
 */
export function reportMissingLazyTriggers(): void {
	const serverDocument = getPageState()?.document;
	if (!serverDocument) return;
	const triggerIds = new Set(
		findReactTriggers(serverDocument).map((element) => element.getAttribute('data-eco-trigger')!),
	);
	const missing = [...triggerIds].filter((id) => !document.querySelector(`[data-eco-trigger="${CSS.escape(id)}"]`));
	if (missing.length === 0) return;
	console.warn(
		`[ecopages] These lazy scripts do not load after a client navigation, because React rendered their Components in the browser: ${listScripts(missing, serverDocument)}. Declare them without "lazy", or import the code in an effect of the Component.`,
	);
}
