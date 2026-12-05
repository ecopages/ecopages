import { expect, it, vi } from 'vitest';
import { getIslandHydrationRuntime, releaseIslandRoot } from './island-runtime.ts';

it('shares Island components and releases only the root that belongs to the removed host', () => {
	const firstRoot = { render: vi.fn(), unmount: vi.fn() };
	const replacementRoot = { render: vi.fn(), unmount: vi.fn() };
	const component = () => 'updated component';
	const runtime = getIslandHydrationRuntime();
	runtime.islandComponents['/island.js#counter'] = component;
	runtime.islandRoots.instance = replacementRoot;

	const shared = getIslandHydrationRuntime();
	expect(shared.islandComponents['/island.js#counter']).toBe(component);
	releaseIslandRoot(shared, 'instance', firstRoot);
	expect(firstRoot.unmount).toHaveBeenCalledOnce();
	expect(shared.islandRoots.instance).toBe(replacementRoot);

	releaseIslandRoot(shared, 'instance', replacementRoot);
	expect(replacementRoot.unmount).toHaveBeenCalledOnce();
	expect(shared.islandRoots.instance).toBeUndefined();
});
