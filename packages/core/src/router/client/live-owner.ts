import { type EcoNavigationOwner, getEcoNavigationRuntime } from './navigation-coordinator.ts';

/**
 * Releases the client state of the runtime that owns the live document, unless that is `incomingOwner`, which is about to
 * replace the page.
 *
 * @remarks
 * The owner is read when the body is about to be replaced and not when the navigation starts: a visitor can leave a
 * React Page while it hydrates, and it may take the document while the navigation prepares or the browser captures the
 * page. The incoming document may name the same owner, but its body still replaces the one the owner rendered into, and
 * a React root left mounted would hold elements that are no longer in the document.
 *
 * A runtime that fails to release is logged and the swap goes on: the page it held is going away.
 */
export function releaseLiveOwner(incomingOwner: EcoNavigationOwner): void {
	const navigationRuntime = getEcoNavigationRuntime();
	const { owner } = navigationRuntime.getOwnerState();
	if (owner === 'none' || owner === incomingOwner) return;
	try {
		navigationRuntime.cleanupOwner(owner);
	} catch (error) {
		console.error('[ecopages] Releasing the outgoing page failed:', error);
	}
}
