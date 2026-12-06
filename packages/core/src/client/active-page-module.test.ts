import { expect, it } from 'vitest';
import { setActivePageModule } from '../client.ts';
import { getActivePageModule } from './active-page-module.ts';

it('publishes the active Page module and clears it on cleanup', () => {
	expect(getActivePageModule()).toBeUndefined();
	setActivePageModule('/assets/page.js?v=3');
	expect(getActivePageModule()).toBe('/assets/page.js?v=3');
	setActivePageModule(undefined);
	expect(getActivePageModule()).toBeUndefined();
});
