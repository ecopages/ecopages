import { describe, expect, it } from 'vitest';
import {
	DEV_TRANSFORM_URL_PREFIX,
	isDevTransformModuleUrl,
	stripModuleUrlQuery,
	withGraphVersion,
	withModuleCacheBust,
} from './hmr-asset-paths.ts';

describe('hmr asset paths', () => {
	it('detects dev transform module URLs', () => {
		expect(isDevTransformModuleUrl(`${DEV_TRANSFORM_URL_PREFIX}/pages/index.js`)).toBe(true);
		expect(isDevTransformModuleUrl(`${DEV_TRANSFORM_URL_PREFIX}/pages/index.js?t=1`)).toBe(true);
		expect(isDevTransformModuleUrl('/assets/built/pages/index.js')).toBe(false);
	});

	it('strips cache-busting query parameters', () => {
		expect(stripModuleUrlQuery('/assets/__eco_dev__/pages/index.js?t=123')).toBe(
			'/assets/__eco_dev__/pages/index.js',
		);
	});

	it('adds cache-busting query parameters', () => {
		expect(withModuleCacheBust('/assets/__eco_dev__/pages/index.js', 42)).toBe(
			'/assets/__eco_dev__/pages/index.js?t=42',
		);
	});

	it('names the vendor graph version after the other query parameters', () => {
		expect(withGraphVersion('/assets/vendors/react.1a2b3c4d.js', 'p.2')).toBe(
			'/assets/vendors/react.1a2b3c4d.js?g=p.2',
		);
		expect(withGraphVersion('/assets/__eco_dev__/a.js?v=abc', 'p.2')).toBe('/assets/__eco_dev__/a.js?v=abc&g=p.2');
		expect(withModuleCacheBust('/assets/__eco_dev__/pages/index.js?g=old', 42, 'p.2')).toBe(
			'/assets/__eco_dev__/pages/index.js?t=42&g=p.2',
		);
	});
});
