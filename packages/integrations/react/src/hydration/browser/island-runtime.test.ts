import { expect, it, vi } from 'vitest';
import { getIslandHydrationRuntime, releaseIslandRoot } from './island-runtime.ts';

it('releases only the root that belongs to the removed host, and keeps the entry of a replacement host', () => {
	const firstRoot = { render: vi.fn(), unmount: vi.fn() };
	const replacementRoot = { render: vi.fn(), unmount: vi.fn() };
	const state = getIslandHydrationRuntime();
	state.islandRoots.instance = replacementRoot;

	releaseIslandRoot(state, 'instance', firstRoot);
	expect(firstRoot.unmount).toHaveBeenCalledOnce();
	expect(state.islandRoots.instance).toBe(replacementRoot);

	releaseIslandRoot(state, 'instance', replacementRoot);
	expect(replacementRoot.unmount).toHaveBeenCalledOnce();
	expect(state.islandRoots.instance).toBeUndefined();
});
