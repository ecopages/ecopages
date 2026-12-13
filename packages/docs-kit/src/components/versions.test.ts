import { describe, expect, it, vi } from 'vitest';
import { parseVersionsManifest } from '../config/versions.ts';
import { loadVersionsManifest, pagePathUnder, versionLinks, versionNotice } from './versions.ts';

const manifest = parseVersionsManifest([
	{ id: '0.12', current: true },
	{ id: '0.11' },
	{ id: '0.10', status: 'unmaintained' },
	{ id: '0.9', hidden: true },
	{ id: '0.13', status: 'unreleased' },
]);

describe('versionLinks', () => {
	it('links the same page on the current docs for the current version and under its folder for the others', () => {
		const links = versionLinks(manifest, { siteBasePath: '', snapshot: '0.10', pagePath: '/docs/core/routing' });

		expect(links.map(({ id, href, selected }) => ({ id, href, selected }))).toEqual([
			{ id: '0.12', href: '/docs/core/routing', selected: false },
			{ id: '0.11', href: '/0.11/docs/core/routing', selected: false },
			{ id: '0.10', href: '/0.10/docs/core/routing', selected: true },
			{ id: '0.13', href: '/0.13/docs/core/routing', selected: false },
		]);
	});

	it('selects the current version on the current docs, under the site basePath', () => {
		const links = versionLinks(manifest, { siteBasePath: '/repo', snapshot: undefined, pagePath: '/' });

		expect(links.find((link) => link.selected)).toMatchObject({ id: '0.12', href: '/repo/' });
		expect(links.find((link) => link.id === '0.11')?.href).toBe('/repo/0.11/');
	});

	it('lists a hidden version only to a reader on it', () => {
		expect(
			versionLinks(manifest, { siteBasePath: '', snapshot: '0.9', pagePath: '/' }).map((link) => link.id),
		).toContain('0.9');
	});

	it('lists a version added to the manifest after the snapshot was built', () => {
		const later = parseVersionsManifest([{ id: '0.11', current: true }, { id: '0.10' }]);

		expect(
			versionLinks(later, { siteBasePath: '', snapshot: '0.10', pagePath: '/' }).map((link) => link.id),
		).toEqual(['0.11', '0.10']);
	});
});

describe('versionNotice', () => {
	it('marks a snapshot older than the current version outdated, and one marked unreleased unreleased', () => {
		expect(versionNotice(manifest, '0.10')).toBe('outdated');
		expect(versionNotice(manifest, '0.13')).toBe('unreleased');
	});

	it('gives no notice on the snapshot of the current version or without a current version', () => {
		expect(versionNotice(manifest, '0.12')).toBeNull();
		expect(versionNotice(parseVersionsManifest([{ id: '0.10' }]), '0.10')).toBeNull();
	});
});

describe('pagePathUnder', () => {
	it('drops the basePath, by whole segments', () => {
		expect(pagePathUnder('/0.10/docs/core/routing', '/0.10')).toBe('/docs/core/routing');
		expect(pagePathUnder('/0.10', '/0.10')).toBe('/');
		expect(pagePathUnder('/0.100/x', '/0.10')).toBe('/0.100/x');
		expect(pagePathUnder('/docs', '')).toBe('/docs');
	});
});

describe('loadVersionsManifest', () => {
	it('reads a valid manifest once per URL', async () => {
		const fetch = vi.fn(async () => Response.json([{ id: '0.12', current: true }]));
		vi.stubGlobal('fetch', fetch);

		const [first, second] = await Promise.all([
			loadVersionsManifest('/valid/versions.json'),
			loadVersionsManifest('/valid/versions.json'),
		]);

		expect(first).toEqual(parseVersionsManifest([{ id: '0.12', current: true }]));
		expect(second).toBe(first);
		expect(fetch).toHaveBeenCalledOnce();
	});

	it('gives null quietly when the request fails or answers an error status', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		vi.stubGlobal(
			'fetch',
			vi.fn(async (url: string) => {
				if (url.startsWith('/offline')) throw new TypeError('Failed to fetch');
				return new Response('missing', { status: 404 });
			}),
		);

		expect(await loadVersionsManifest('/offline/versions.json')).toBeNull();
		expect(await loadVersionsManifest('/missing/versions.json')).toBeNull();
		expect(error).not.toHaveBeenCalled();
	});

	it.each([
		['a body that is not JSON', '/not-json/versions.json', 'not json'],
		['an invalid manifest', '/invalid/versions.json', JSON.stringify([{ label: 'no id' }])],
	])('reports %s in the console and gives null', async (_, url, body) => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response(body)),
		);

		expect(await loadVersionsManifest(url)).toBeNull();
		expect(error).toHaveBeenCalledOnce();
	});

	it('asks again after a failed read, and keeps the manifest once a read succeeds', async () => {
		const fetch = vi
			.fn<(url: string) => Promise<Response>>()
			.mockRejectedValueOnce(new TypeError('Failed to fetch'))
			.mockImplementation(async () => Response.json([{ id: '0.12', current: true }]));
		vi.stubGlobal('fetch', fetch);

		expect(await loadVersionsManifest('/retry/versions.json')).toBeNull();
		const versions = await loadVersionsManifest('/retry/versions.json');
		expect(versions).toEqual(parseVersionsManifest([{ id: '0.12', current: true }]));
		expect(await loadVersionsManifest('/retry/versions.json')).toBe(versions);
		expect(fetch).toHaveBeenCalledTimes(2);
	});
});
