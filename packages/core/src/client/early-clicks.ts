/**
 * The clicks a visitor makes on an Island Host before anything can answer them.
 *
 * @remarks
 * For an Integration whose framework records none itself. The server stamps {@link EARLY_CLICKS_ATTRIBUTE} on a host and
 * links {@link EARLY_CLICK_RECORDER} where the HTML has one. The browser calls {@link replayEarlyClicks} once the host
 * has hydrated.
 *
 * @module
 */

/** An Island Host with this attribute has its clicks recorded until it hydrates. */
export const EARLY_CLICKS_ATTRIBUTE = 'data-eco-early-clicks';

/**
 * The content of the classic script that records, written inline so it listens before any other script has loaded.
 *
 * @remarks
 * It listens in the bubble phase of `window`. A click that a trigger of `startLateIslands` holds stops at the host and
 * never gets there, so the trigger alone replays it. It never calls `preventDefault()`, so links and forms keep working.
 *
 * It keeps the target and the path of the event, which are gone once the dispatch is over. The target is the one the
 * document sees, so a click inside a custom element belongs to that element. A host whose queue is `null` is not
 * recorded any more.
 */
export const EARLY_CLICK_RECORDER = `window.ecoRecordsClicks||(window.ecoRecordsClicks=!0,addEventListener("click",e=>{const h=e.target.closest?.("[${EARLY_CLICKS_ATTRIBUTE}]");h&&h.ecoEarlyClicks!==null&&(h.ecoEarlyClicks||=[]).push([e.target,e.composedPath(),e])}))`;

type RecordedClick = [target: Element, path: EventTarget[], event: Event];

type RecordedHost = HTMLElement & { ecoEarlyClicks?: RecordedClick[] | null };

/** Matches an element whose click does something without a script, whatever its form. */
const ACTS_ON_CLICK =
	':is(a, area)[href], summary, [popovertarget], [commandfor], input:is([type="checkbox" i], [type="radio" i], [type="file" i], [type="color" i])';

/** Whether the browser already ran something for a click that went through `node`. */
function hasDefaultAction(node: EventTarget): boolean {
	if (!(node instanceof Element)) return false;
	if (node instanceof HTMLLabelElement) return node.control !== null;
	if (node instanceof HTMLButtonElement || node instanceof HTMLInputElement) {
		if (node.form && ['submit', 'reset', 'image'].includes(node.type)) return true;
	}
	return node.matches(ACTS_ON_CLICK);
}

/** Whether `host` has recorded clicks that wait for it to hydrate. */
export function hasEarlyClicks(host: HTMLElement): boolean {
	return Boolean((host as RecordedHost).ecoEarlyClicks?.length);
}

/** Ends the recording of `host` and forgets its clicks, for one whose code failed to load or to render. */
export function dropEarlyClicks(host: HTMLElement): void {
	(host as RecordedHost).ecoEarlyClicks = null;
}

/**
 * Ends the recording of `host` and dispatches its recorded clicks again, in order. Call it once the host can take
 * events.
 *
 * @remarks
 * Recording ends before this returns. Each click is dispatched in a microtask of its own, so a framework that applies
 * state in a microtask has applied that of one click before the next.
 *
 * The first dispatch of a click reached every listener but those of the framework, which had none yet. So the second
 * one goes to the element the framework rendered, not into what is inside it, and ends at the host.
 *
 * A click whose default action the browser ran, such as one on a link, a submit button or a checkbox, is left out,
 * since dispatching it would run the action again. So is one on an element that left the page.
 *
 * @param foreign - A selector for the elements in the host whose content another framework renders.
 */
export async function replayEarlyClicks(host: HTMLElement, foreign: string): Promise<void> {
	const recorded = (host as RecordedHost).ecoEarlyClicks ?? [];
	dropEarlyClicks(host);
	const endAtHost = (event: Event) => event.stopPropagation();
	for (const [target, path, event] of recorded) {
		if (path.some(hasDefaultAction)) continue;
		await null;
		const boundary = target.closest(foreign);
		const receiver = boundary && host.contains(boundary) ? boundary : target;
		if (!receiver.isConnected) continue;
		host.addEventListener(event.type, endAtHost);
		receiver.dispatchEvent(new (event.constructor as typeof MouseEvent)(event.type, event));
		host.removeEventListener(event.type, endAtHost);
	}
}
