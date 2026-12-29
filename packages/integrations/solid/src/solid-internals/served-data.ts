import { isHydrating } from 'solid-js';
import { sharedConfig } from 'solid-js/internal';
import { unreadableHydrationState } from './hydration-state.ts';

/**
 * Has the view that hydrates create its elements, while it still reads the data of the server render.
 *
 * @remarks
 * Solid leaves the text, the attributes and the structure of an element it claims as the server wrote them. A Page
 * inside a Layout that stays reads the live state of that Layout, and the server rendered it with the state a Layout
 * starts with. Solid renders the fallback of a boundary that failed on the server this way itself. Call it in the view,
 * since `hydrate` sets the function up again when it starts.
 *
 * @returns What has Solid claim elements again.
 * @throws When Solid claims elements all the same, because it asks another way.
 */
export function createServedElements(): () => void {
	const { isClaiming } = sharedConfig;
	sharedConfig.isClaiming = () => false;
	if (isHydrating()) throw unreadableHydrationState('Solid claims elements in a view that creates its own.');
	return () => (sharedConfig.isClaiming = isClaiming);
}
