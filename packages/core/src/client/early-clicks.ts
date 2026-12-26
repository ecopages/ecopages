/**
 * The clicks a visitor makes on an Island Host before anything can answer them.
 *
 * @remarks
 * For an Integration whose framework records none itself. The server stamps {@link EARLY_CLICKS_ATTRIBUTE} on a host and
 * links {@link EARLY_CLICK_RECORDER} where the HTML has one. The browser calls {@link takeEarlyClicks} when the host
 * hydrates, and then {@link replayEarlyClicks}.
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
 * document sees, so a click inside a custom element belongs to that element. Each host around it keeps the click, since
 * each has a framework root of its own. A host whose queue is `null` is not recorded any more.
 *
 * It has to run once per document. A head script with a script id does: a client router keeps it in the head and never
 * runs it again.
 */
export const EARLY_CLICK_RECORDER = `addEventListener("click",e=>{for(let h=e.target;h=h?.closest?.("[${EARLY_CLICKS_ATTRIBUTE}]");h=h.parentElement)h.ecoEarlyClicks!==null&&(h.ecoEarlyClicks||=[]).push([e.target,e.composedPath(),e])})`;

export type RecordedClick = [target: Element, path: EventTarget[], event: Event];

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

/** Ends the recording of `host` and returns its clicks, in order. Call it as soon as the framework answers clicks. */
export function takeEarlyClicks(host: HTMLElement): RecordedClick[] {
	const recorded = (host as RecordedHost).ecoEarlyClicks ?? [];
	(host as RecordedHost).ecoEarlyClicks = null;
	return recorded;
}

/**
 * Dispatches the clicks {@link takeEarlyClicks} returned for `host` again, in order. Call it once the components in the
 * host are ready, their effects included.
 *
 * @remarks
 * Each click is dispatched in a microtask of its own, so a framework that applies
 * state in a microtask has applied that of one click before the next.
 *
 * The framework had no listener for the first dispatch, and other listeners did. So the second one goes to the element
 * the framework rendered, not into the foreign content inside it, and ends at the host. A listener on the way there
 * hears the click twice: one in the capture phase above the host, or one a script added to an element of the framework.
 *
 * A click whose default action the browser ran, such as one on a link, a submit button or a checkbox, is left out,
 * since dispatching it would run the action again. So is one on an element that left the page.
 *
 * @param foreign - A selector for the elements in the host whose content another framework renders.
 */
export async function replayEarlyClicks(
	host: HTMLElement,
	clicks: readonly RecordedClick[],
	foreign: string,
): Promise<void> {
	const endAtHost = (event: Event) => event.stopPropagation();
	for (const [target, path, event] of clicks) {
		if (path.some(hasDefaultAction)) continue;
		await null;
		let receiver = target;
		for (let element = target.closest(foreign); element && host.contains(element);) {
			receiver = element;
			element = element.parentElement?.closest(foreign) ?? null;
		}
		if (!receiver.isConnected) continue;
		host.addEventListener(event.type, endAtHost);
		receiver.dispatchEvent(new (event.constructor as typeof MouseEvent)(event.type, event));
		host.removeEventListener(event.type, endAtHost);
	}
}
