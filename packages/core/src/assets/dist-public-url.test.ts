import { describe, expect, it } from 'vitest';
import { distPublicUrl } from './dist-public-url.ts';

describe('distPublicUrl', () => {
	it('names a built file by its path from the client output, under the Base Path', () => {
		expect(distPublicUrl('', '/app/dist/client', '/app/dist/client/assets/app.js')).toBe('/assets/app.js');
		expect(distPublicUrl('/sub', '/app/dist/client', '/app/dist/client/assets/app.js')).toBe('/sub/assets/app.js');
	});

	it('does not mistake a client output under a folder named like the Base Path for the prefix', () => {
		expect(distPublicUrl('/sub', '/sub/dist/client', '/sub/dist/client/assets/app.js')).toBe('/sub/assets/app.js');
	});
});
