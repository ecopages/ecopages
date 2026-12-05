import { describe, expect, it } from 'vitest';
import { getDevToolbarPackageSpec } from './dev-toolbar-package.ts';

describe('dev-toolbar package resolution', () => {
	it('returns undefined when no package is configured', () => {
		expect(getDevToolbarPackageSpec({})).toBeUndefined();
		expect(getDevToolbarPackageSpec({ devToolbar: {} })).toBeUndefined();
	});

	it('returns the configured package specifier', () => {
		expect(
			getDevToolbarPackageSpec({
				devToolbar: { package: '@acme/dev-toolbar' },
			}),
		).toBe('@acme/dev-toolbar');
	});
});
