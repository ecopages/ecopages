/**
 * The browser half of the lazy trigger of a Component that React Flight rendered.
 *
 * @remarks
 * The server writes the trigger into the HTML of a Page. Output that only the browser renders, after a refresh or from a
 * server function, has no HTML, so the trigger goes on the element React makes, which a ref of a Fragment finds without
 * an element of its own. The script injector watches the document for triggers.
 *
 * @module
 */

import {
	createElement,
	Fragment,
	useCallback,
	useLayoutEffect,
	useRef,
	useState,
	type FragmentInstance,
	type ReactNode,
} from 'react';
import type {} from 'react-dom';
import { GLOBAL_INJECTOR_MAP_TYPE } from '@ecopages/core/internal/client';

const TRIGGER_ATTRIBUTE = 'data-eco-trigger';
/** The elements that core's `isHiddenTag` names. */
const HIDDEN_ELEMENTS = 'base, link, meta, script, style, template, title';

/** The first element that can hold a trigger, by the rules the server uses on HTML. */
function findTriggerElement(element: Element): Element | undefined {
	if (element.matches(HIDDEN_ELEMENTS)) return undefined;
	if (!(element instanceof HTMLElement) || element.style.display !== 'contents') return element;
	for (const child of element.children) {
		const found = findTriggerElement(child);
		if (found) return found;
	}
	return undefined;
}

const reported = new Set<string>();

/**
 * Warns once of a trigger the Page lists no scripts for, so the element gets one that loads nothing.
 *
 * @remarks
 * A Page lists the triggers of the Components its dependencies reach. One that only a server function or a refresh
 * renders, and that no import of the Page leads to by name, is not among them.
 */
function assertListed(triggerId: string, element: Element): void {
	if (reported.has(triggerId)) return;
	const maps = document.querySelectorAll(`script[type="${GLOBAL_INJECTOR_MAP_TYPE}"]`);
	if ([...maps].some((map) => map.textContent?.includes(triggerId))) return;
	reported.add(triggerId);
	console.warn(
		'[ecopages] The lazy scripts of a Component a server component rendered do not load: this Page lists none for it. Add the Component to "dependencies.components" of the Page.',
		element,
	);
}

/**
 * Puts the trigger on the first element React observes with it.
 *
 * @remarks
 * A Fragment ref only tells which elements are in it to an observer, of which it calls `observe`, also for the elements
 * React adds later. The observer never observes anything itself. An element that holds a trigger keeps it: it is the one
 * the server chose, or the one of an inner Component.
 */
class TriggerPlacer extends ResizeObserver {
	private readonly triggerId: string;
	private placed: Element | undefined;

	constructor(triggerId: string) {
		super(() => undefined);
		this.triggerId = triggerId;
	}

	/** Whether the element that held the trigger left the document. */
	lostElement(): boolean {
		return this.placed !== undefined && !this.placed.isConnected;
	}

	override observe(observed: Element): void {
		const element = findTriggerElement(observed);
		if (!element || element.hasAttribute(TRIGGER_ATTRIBUTE)) {
			if (element?.getAttribute(TRIGGER_ATTRIBUTE) === this.triggerId) this.placed = element;
			return;
		}
		if (this.placed?.isConnected) {
			if (!(element.compareDocumentPosition(this.placed) & Node.DOCUMENT_POSITION_FOLLOWING)) return;
			this.placed.removeAttribute(TRIGGER_ATTRIBUTE);
		}
		element.setAttribute(TRIGGER_ATTRIBUTE, this.triggerId);
		this.placed = element;
		assertListed(this.triggerId, element);
	}

	override unobserve(): void {}
}

/**
 * @remarks
 * Layout effects, not the ref itself, so an inner Component places its trigger before an outer one. React tells an
 * observer of new elements only, so when the element with the trigger is gone, a new placer reads the ones that stayed.
 */
export function LazyTrigger({ triggerId, children }: { triggerId: string; children?: ReactNode }): ReactNode {
	const [fragment, setFragment] = useState<FragmentInstance | null>(null);
	const placer = useRef<TriggerPlacer | null>(null);
	const place = useCallback(
		(target: FragmentInstance) => {
			if (placer.current) target.unobserveUsing(placer.current);
			placer.current = new TriggerPlacer(triggerId);
			target.observeUsing(placer.current);
		},
		[triggerId],
	);
	useLayoutEffect(() => {
		if (!fragment) return;
		place(fragment);
		return () => {
			if (placer.current) fragment.unobserveUsing(placer.current);
			placer.current = null;
		};
	}, [fragment, place]);
	useLayoutEffect(() => {
		if (fragment && placer.current?.lostElement()) place(fragment);
	});
	return createElement(Fragment, { ref: setFragment }, children);
}
