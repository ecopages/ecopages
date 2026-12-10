import { expect, it } from 'vitest';
import { stubBasePath } from './base-path.test-utils.ts';
import { getBaseUrl, toAbsoluteUrl } from '../client.ts';

it('builds absolute URLs on the origin the page was loaded from', () => {
	stubBasePath('/sub');
	expect(getBaseUrl()).toBe(location.origin);
	expect(toAbsoluteUrl('/docs/intro')).toBe(`${location.origin}/sub/docs/intro`);
});
