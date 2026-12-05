import { expect, it, vi } from 'vitest';
import {
	bumpMountGeneration,
	cleanupPageRoot,
	clearPageState,
	getMountGeneration,
	getPageRoot,
	getPageState,
	setCleanupPageRoot,
	setPageRoot,
	setPageState,
} from './page-runtime.ts';

it('shares the active Page state and root until cleanup releases them', () => {
	const page = { module: '/page.js', props: { count: 1 }, tiers: [{ title: 'Layout' }] };
	const root = { render: vi.fn(), unmount: vi.fn() };
	const generation = getMountGeneration();
	setPageState(page);
	setPageRoot(root);
	setCleanupPageRoot(() => {
		bumpMountGeneration();
		clearPageState();
		setPageRoot(null);
		root.unmount();
	});

	expect(getPageState()).toEqual(page);
	expect(getPageRoot()).toBe(root);
	cleanupPageRoot();
	cleanupPageRoot();

	expect(getPageState()).toBeUndefined();
	expect(getPageRoot()).toBeNull();
	expect(getMountGeneration()).toBe(generation + 1);
	expect(root.unmount).toHaveBeenCalledOnce();
});
