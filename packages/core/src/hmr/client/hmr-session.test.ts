import { expect, it } from 'vitest';
import { isHmrConnected, readHydrationDuration, reportHydrationDuration } from '../../dev-client.ts';
import { setHmrConnected } from './hmr-session.ts';

it('reports whether the HMR socket is connected', () => {
	expect(isHmrConnected()).toBe(false);
	setHmrConnected(true);
	expect(isHmrConnected()).toBe(true);
	setHmrConnected(false);
	expect(isHmrConnected()).toBe(false);
});

it('retains the latest reported hydration duration', () => {
	expect(readHydrationDuration()).toBeUndefined();
	reportHydrationDuration(0);
	expect(readHydrationDuration()).toBe(0);
	reportHydrationDuration(23);
	expect(readHydrationDuration()).toBe(23);
});
