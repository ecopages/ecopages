/**
 * A copy of `@ecopages/scripts-injector/triggers`, until a release of that package has the entry.
 *
 * @module
 */
import type { DependencyLazyTrigger } from '@ecopages/core';

export type LoadTrigger = DependencyLazyTrigger;

/**
 * Event types whose default action is cancelled while the event is held, because the
 * replay performs it again. Any other default action (typing, focus, the click that follows
 * a tap) cannot be repeated from script, so it is left to happen at once.
 */
const REPLAYED_DEFAULTS = new Set(['click', 'submit']);

/** Event interfaces a clone keeps, most specific first. Not every browser defines all of them. */
const EVENT_INTERFACES = [
	'PointerEvent',
	'WheelEvent',
	'DragEvent',
	'MouseEvent',
	'KeyboardEvent',
	'TouchEvent',
	'InputEvent',
	'FocusEvent',
	'CustomEvent',
] as const;

type EventConstructor = new (type: string, init?: EventInit) => Event;

/**
 * Clones an event with its interface and properties.
 *
 * @remarks
 * An event has a property for each member of its own init dictionary, so it can be passed as
 * that dictionary.
 */
function cloneEvent(event: Event): Event {
	for (const name of EVENT_INTERFACES) {
		const EventInterface = window[name] as EventConstructor | undefined;
		if (EventInterface && event instanceof EventInterface) return new EventInterface(event.type, event);
	}

	return new Event(event.type, event);
}

/** Elements that handle a click themselves, so a label around them does not pass it to its control. */
const CLICK_OWNERS = 'a[href], button, input, select, textarea, label';

/**
 * Dispatches a replayed click, and makes sure a label still activates its control.
 *
 * @remarks
 * Firefox skips that default action for a synthetic click that follows a real mouse press, so the
 * control is clicked here when the browser has not done it.
 */
function dispatchClick(target: EventTarget, click: Event): void {
	const owner = target instanceof Element ? target.closest(CLICK_OWNERS) : null;
	const control = owner instanceof HTMLLabelElement ? owner.control : null;
	if (!control) {
		target.dispatchEvent(click);
		return;
	}

	let activated = false;
	const onControlClick = (): void => {
		activated = true;
	};
	control.addEventListener('click', onControlClick, true);
	const allowed = target.dispatchEvent(click);
	control.removeEventListener('click', onControlClick, true);
	if (allowed && !activated) control.click();
}

/**
 * Stops an event and returns a function that replays it.
 *
 * @remarks
 * A clone of a click performs the default action, as a user's click does. It is used rather than
 * `.click()` because it keeps modifier keys and coordinates. A clone of a submit does nothing, so
 * that one replays with `requestSubmit()`. The target is read now, because `composedPath()` is empty once dispatch ends; it
 * sees through shadow roots, unlike `event.target`.
 */
function holdEvent(event: Event): () => void {
	const target = event.composedPath()[0] ?? event.target;

	event.stopImmediatePropagation();
	if (REPLAYED_DEFAULTS.has(event.type)) event.preventDefault();

	if (event.type === 'submit' && target instanceof HTMLFormElement) {
		const submitter = (event as SubmitEvent).submitter as HTMLButtonElement | HTMLInputElement | null;
		/** `requestSubmit()` throws for a submitter that has left the form since. */
		return () => target.requestSubmit(submitter?.form === target ? submitter : null);
	}

	const clone = cloneEvent(event);
	if (event.type === 'click' && target) return () => dispatchClick(target, clone);
	return () => target?.dispatchEvent(clone);
}

const DEFAULT_ROOT_MARGIN = '50px 0px';

function createObserver(
	callback: IntersectionObserverCallback,
	value: string | boolean | undefined,
): IntersectionObserver {
	const rootMargin = typeof value === 'string' && value !== 'true' && value.trim() ? value : DEFAULT_ROOT_MARGIN;
	try {
		return new IntersectionObserver(callback, { rootMargin });
	} catch (error) {
		console.error(`[scripts-injector] Invalid on:visible margin "${rootMargin}", using the default`, error);
		return new IntersectionObserver(callback, { rootMargin: DEFAULT_ROOT_MARGIN });
	}
}

/** Calls `run` once the element is in the viewport, or within the margin `value` gives. */
function whenVisible(element: Element, value: string | boolean | undefined, run: () => void): () => void {
	const observer = createObserver((entries) => {
		if (!entries.some((entry) => entry.isIntersecting)) return;
		observer.disconnect();
		run();
	}, value);
	observer.observe(element);
	return () => observer.disconnect();
}

/** The longest `on:idle` waits, so a page that is never idle still loads the scripts. */
const IDLE_TIMEOUT_MS = 2000;

/**
 * Calls `run` when the browser is idle.
 *
 * @remarks
 * A browser without `requestIdleCallback` (Safari) runs it after the page has loaded.
 */
function whenIdle(run: () => void): () => void {
	if (typeof window.requestIdleCallback === 'function') {
		const handle = window.requestIdleCallback(run, { timeout: IDLE_TIMEOUT_MS });
		return () => window.cancelIdleCallback(handle);
	}

	let timer: ReturnType<typeof setTimeout>;
	const wait = (delay: number): void => {
		clearTimeout(timer);
		timer = setTimeout(() => {
			cancel();
			run();
		}, delay);
	};
	const onLoad = (): void => wait(0);
	const cancel = (): void => {
		clearTimeout(timer);
		window.removeEventListener('load', onLoad);
	};
	wait(document.readyState === 'complete' ? 0 : IDLE_TIMEOUT_MS);
	if (document.readyState !== 'complete') window.addEventListener('load', onLoad);
	return cancel;
}

/**
 * Holds each of `types` until what `prepare` returns has settled, then replays it. `prepare` returns `undefined` when
 * there is nothing to wait for: the event then passes, and no later one is held.
 *
 * @remarks
 * Listens in the capture phase, so an event is held before any handler inside the element sees it.
 */
function holdEvents(
	element: Element,
	types: readonly string[],
	prepare: (event: Event) => Promise<void> | undefined,
): () => void {
	const listener = async (event: Event): Promise<void> => {
		const ready = prepare(event);
		if (!ready) {
			unbind();
			return;
		}

		const replay = holdEvent(event);
		await ready;
		/** Unbind first, or the replayed event would be held again. */
		unbind();
		replay();
	};
	const unbind = (): void => {
		for (const type of types) element.removeEventListener(type, listener, true);
	};

	for (const type of types) element.addEventListener(type, listener, true);
	return unbind;
}

function readEventTypes(value: string | boolean | undefined): string[] {
	return (typeof value === 'string' ? value : '')
		.split(',')
		.map((type) => type.trim())
		.filter(Boolean);
}

/** The events held whatever the trigger is: losing one leaves the visitor with a control that did nothing. */
const ALWAYS_HELD = ['click', 'submit'];

/**
 * Calls `start` once, when `trigger` fires for `element`, and keeps what the visitor does until it is ready.
 *
 * @remarks
 * For code that is more than a script tag, such as a component that has to hydrate: the promise `start` returns says
 * when the element can take events. The events of `on:interaction` are held until then and replayed in order. So are
 * `click` and `submit` under every trigger, and either starts it at once: a visitor who clicks does not wait for idle.
 * If `start` rejects, the error is logged and the events are replayed, so a link or a form still works.
 *
 * @returns A function that removes the trigger. An event already held is still replayed.
 */
export function bindTrigger(
	element: Element,
	trigger: LoadTrigger,
	start: (reason: string) => Promise<void>,
): () => void {
	let ready: Promise<void> | undefined;
	const begin = (reason: string): Promise<void> => {
		ready ??= (async () => start(reason))()
			.catch((error: unknown) => console.error('[scripts-injector] A trigger failed to start its element', error))
			.finally(unbind);
		return ready;
	};

	const interactions = 'on:interaction' in trigger ? readEventTypes(trigger['on:interaction']) : [];
	const release = holdEvents(element, [...new Set([...interactions, ...ALWAYS_HELD])], (event) =>
		begin(`interaction:${event.type}`),
	);
	let stopWaiting: (() => void) | undefined;
	if ('on:idle' in trigger) stopWaiting = whenIdle(() => void begin('idle'));
	if ('on:visible' in trigger) {
		stopWaiting = whenVisible(element, trigger['on:visible'], () => void begin('visible'));
	}

	function unbind(): void {
		stopWaiting?.();
		release();
	}
	return unbind;
}
