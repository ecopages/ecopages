import { expect, it } from 'vitest';
import { isHmrConnected, readHydrationDuration, reportHydrationDuration, setActivePageModule } from '../../client.ts';
import { getActivePageModule, setHmrConnected } from './hmr-session.ts';

it('reports whether the HMR socket is connected', () => {
	expect(isHmrConnected()).toBe(false);
	setHmrConnected(true);
	expect(isHmrConnected()).toBe(true);
	setHmrConnected(false);
	expect(isHmrConnected()).toBe(false);
});

it('publishes the active Page module and clears it on cleanup', () => {
	expect(getActivePageModule()).toBeUndefined();
	setActivePageModule('/assets/page.js?v=3');
	expect(getActivePageModule()).toBe('/assets/page.js?v=3');
	setActivePageModule(undefined);
	expect(getActivePageModule()).toBeUndefined();
});

it('retains the latest reported hydration duration', () => {
	expect(readHydrationDuration()).toBeUndefined();
	reportHydrationDuration(0);
	expect(readHydrationDuration()).toBe(0);
	reportHydrationDuration(23);
	expect(readHydrationDuration()).toBe(23);
});
