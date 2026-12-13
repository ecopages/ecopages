import { expect, it } from 'vitest';
import { toPagePath } from '../client.ts';

it('spells a Page path in a browser that no ecopages build defined anything for', () => {
	expect(toPagePath('/docs/intro?tab=1')).toBe('/docs/intro/?tab=1');
	expect(toPagePath('/')).toBe('/');
});
