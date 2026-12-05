import { expect, it, vi } from 'vitest';
import { cleanupPageRoot, setCleanupPageRoot, setPageHmrUnregister } from './page-runtime.ts';

it('runs the registered cleanup once, also when the cleanup asks for cleanup again', () => {
	const cleanup = vi.fn(() => cleanupPageRoot());
	setCleanupPageRoot(cleanup);

	cleanupPageRoot();
	cleanupPageRoot();

	expect(cleanup).toHaveBeenCalledOnce();
});

it('unregisters the handler of the previous Page when a new one registers', () => {
	const first = vi.fn();
	const second = vi.fn();
	setPageHmrUnregister(first);

	setPageHmrUnregister(second);

	expect(first).toHaveBeenCalledOnce();
	expect(second).not.toHaveBeenCalled();
	setPageHmrUnregister(undefined);
	expect(second).toHaveBeenCalledOnce();
});
