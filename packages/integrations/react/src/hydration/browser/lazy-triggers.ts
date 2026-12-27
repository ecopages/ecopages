import { FOREIGN_SUBTREE_TAG } from '../foreign-subtree.ts';

const TRIGGER_ATTRIBUTE = 'data-eco-trigger';

/** The elements in `root` that React renders and that hold a lazy trigger; React leaves a Foreign Subtree as it is. */
export function findReactTriggers(root: Node & ParentNode): Element[] {
	return Array.from(root.querySelectorAll(`[${TRIGGER_ATTRIBUTE}]`)).filter((element) => {
		const subtree = element.closest(FOREIGN_SUBTREE_TAG);
		return !subtree || !root.contains(subtree);
	});
}

/**
 * Takes the lazy triggers off the elements React is about to hydrate, and returns the function that puts them back.
 *
 * @remarks
 * Only the server knows the trigger of a Component, so the browser's render has none and React would report the
 * attribute as a mismatch, and those the script injector adds to an element it watches. The injector lets go of an
 * element that loses its trigger, before React starts, and takes it up again when the trigger is back.
 *
 * @param reportReplaced - Gets the triggers whose element is gone, since React creates new ones after a mismatch.
 */
export function liftLazyTriggers(root: Node & ParentNode, reportReplaced?: (triggerIds: string[]) => void): () => void {
	const lifted = findReactTriggers(root).map((element) => {
		const triggerId = element.getAttribute(TRIGGER_ATTRIBUTE)!;
		element.removeAttribute(TRIGGER_ATTRIBUTE);
		return { element, triggerId };
	});
	return () => {
		const replaced: string[] = [];
		for (const { element, triggerId } of lifted.splice(0)) {
			element.setAttribute(TRIGGER_ATTRIBUTE, triggerId);
			if (!element.isConnected) replaced.push(triggerId);
		}
		if (replaced.length > 0) reportReplaced?.(replaced);
	};
}
