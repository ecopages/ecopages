import { GLOBAL_INJECTOR_MAP_TYPE } from '../types/partial.ts';

type TriggerMap = Record<string, Record<string, { scripts?: string[] }>>;

function readTriggerMap(source: Document): TriggerMap {
	const script = source.querySelector(`script[type="${GLOBAL_INJECTOR_MAP_TYPE}"]`);
	return JSON.parse(script?.textContent || '{}') as TriggerMap;
}

/** Names the lazy scripts of `triggerIds`, from the trigger map of `source`. */
export function listLazyScripts(triggerIds: Iterable<string>, source: Document): string {
	const triggers = readTriggerMap(source);
	const scripts = [...triggerIds].flatMap((id) =>
		Object.values(triggers[id] ?? {}).flatMap((rule) => rule.scripts ?? []),
	);
	return [...new Set(scripts)].join(', ');
}

export type MissingLazyTriggersOptions = {
	/** The framework that rendered the Page in the browser. */
	framework: string;
	/** Where a Component can import the code instead, such as "an effect of the Component". */
	importPlace: string;
};

/**
 * Warns of the lazy scripts a client navigation leaves out, in development.
 *
 * @remarks
 * A framework that renders the next Page in the browser does not know the triggers of its Components, which only the
 * server render has. The server document of the Page tells which ones are missing. A Layout that stays keeps its
 * elements, and so its triggers.
 *
 * @param expected The elements of `serverDocument` that hold a trigger and that the framework renders.
 */
export function reportMissingLazyTriggers(
	expected: Iterable<Element>,
	serverDocument: Document,
	{ framework, importPlace }: MissingLazyTriggersOptions,
): void {
	const triggerIds = new Set(Array.from(expected, (element) => element.getAttribute('data-eco-trigger')!));
	const missing = [...triggerIds].filter((id) => !document.querySelector(`[data-eco-trigger="${CSS.escape(id)}"]`));
	if (missing.length === 0) return;
	console.warn(
		`[ecopages] These lazy scripts do not load after a client navigation, because ${framework} rendered their Components in the browser: ${listLazyScripts(missing, serverDocument)}. Declare them without "lazy", or import the code in ${importPlace}.`,
	);
}
