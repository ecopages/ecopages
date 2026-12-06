import { expect, it, vi } from 'vitest';
import { getRegisteredRerunScript, registerRerunScript } from './registry.ts';

it('returns a function that unregisters the rerun callback', () => {
	const callback = vi.fn();
	const unregister = registerRerunScript('acme-boot', callback);
	try {
		expect(getRegisteredRerunScript('acme-boot')).toBe(callback);
	} finally {
		unregister();
	}
	expect(getRegisteredRerunScript('acme-boot')).toBeNull();
});

it('keeps a replacement callback when the old registration is removed', () => {
	const unregisterFirst = registerRerunScript('acme-boot', vi.fn());
	const replacement = vi.fn();
	const unregisterReplacement = registerRerunScript('acme-boot', replacement);
	try {
		unregisterFirst();
		expect(getRegisteredRerunScript('acme-boot')).toBe(replacement);
	} finally {
		unregisterReplacement();
	}
});

it('returns no registered callback for a missing script id', () => {
	expect(getRegisteredRerunScript(null)).toBeNull();
});
