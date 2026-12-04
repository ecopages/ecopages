import { describe, expect, it } from 'vitest';
import type { EcopagesJsxHmrStrategy } from '../ecopages-jsx-hmr-strategy.ts';
import { EcopagesJsxDevTransformContributor } from './ecopages-jsx-dev-transform-contributor.ts';

describe('EcopagesJsxDevTransformContributor', () => {
	it('declares the JSX runtimes of @ecopages/jsx as vendor entries, resolved from this package', () => {
		const contributor = new EcopagesJsxDevTransformContributor({
			strategy: {} as EcopagesJsxHmrStrategy,
			getMdxLoaderPlugin: () => undefined,
		});

		const { resolveFrom, specifiers } = contributor.getVendorEntries();

		expect(specifiers).toEqual(['@ecopages/jsx/jsx-runtime', '@ecopages/jsx/jsx-dev-runtime']);
		expect(resolveFrom).toMatch(/ecopages-jsx[\\/]src[\\/]dev-transform$/u);
	});
});
