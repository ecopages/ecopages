import { afterEach, describe, expect, it, vi } from 'vitest';
import { BUILD_ERROR_PROBE_HEADER } from '../hmr-asset-paths.ts';
import { isBuildErrorImport } from './refused-import.ts';

describe('isBuildErrorImport', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('asks the server about the URL as a probe, so the answer is the one the failed import got', async () => {
		const fetchMock = vi.fn(async () => new Response('', { status: 500 }));
		vi.stubGlobal('fetch', fetchMock);

		await isBuildErrorImport('/assets/__eco_dev__/components/clicker.tsx?v=8');

		expect(fetchMock).toHaveBeenCalledWith('/assets/__eco_dev__/components/clicker.tsx?v=8', {
			cache: 'no-store',
			headers: { [BUILD_ERROR_PROBE_HEADER]: '1' },
		});
	});

	it.each([
		[500, true],
		[409, false],
		[200, false],
	])('answers %i with %s', async (status, expected) => {
		vi.stubGlobal('fetch', async () => new Response('', { status }));

		expect(await isBuildErrorImport('/m.js?v=1')).toBe(expected);
	});

	it('answers false when the server cannot be reached', async () => {
		vi.stubGlobal('fetch', async () => {
			throw new TypeError('Failed to fetch');
		});

		expect(await isBuildErrorImport('/m.js?v=1')).toBe(false);
	});
});
