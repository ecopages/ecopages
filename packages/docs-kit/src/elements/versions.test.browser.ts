import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadVersionsManifest } from '@ecopages/docs-kit/components';
import type { RadiantElement } from '@ecopages/radiant/core/radiant-element';
import './index.ts';
import { stubPageFormat } from '../../../core/src/utils/page-format.test-utils.ts';

const start = location.pathname;
let manifests: Record<string, unknown>;

function render(markup: string): HTMLElement {
	document.body.innerHTML = markup;
	return document.body.firstElementChild as HTMLElement;
}

/**
 * Settles once `element` has handled the manifest at `url` and rendered the result.
 *
 * @remarks
 * Call it after the element fetched the manifest: its `.then` on the shared load is registered by then, so it runs
 * before this one. A missing manifest is dropped from the cache once loaded, so the call may fetch it again, which
 * leaves the element's handling done all the same.
 */
async function manifestHandled(element: HTMLElement, url: string): Promise<void> {
	await loadVersionsManifest(url);
	await (element as RadiantElement).updateComplete;
}

beforeEach(() => {
	manifests = {};
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string) =>
			url in manifests ? Response.json(manifests[url]) : new Response('Not found', { status: 404 }),
		),
	);
});

afterEach(() => {
	history.replaceState(null, '', start);
	document.body.innerHTML = '';
	vi.unstubAllGlobals();
});

describe('the version banner of a snapshot', () => {
	it('links the same page on the current docs when versions.json marks a later version current', async () => {
		manifests['/banner-outdated/versions.json'] = [{ id: '0.11', current: true }, { id: '0.10' }];
		history.replaceState(null, '', '/0.10/docs/core/routing');
		const banner = render(
			`<docs-version-banner manifest-url="/banner-outdated/versions.json" base-path="/0.10" site-base-path="" snapshot="0.10" outdated-label="Old docs." current-label="Read the current version"></docs-version-banner>`,
		);

		await expect.poll(() => banner.querySelector('a')?.getAttribute('href')).toBe('/docs/core/routing/');
		expect(banner.textContent).toContain('Old docs.');
		expect(banner.querySelector('[role="alert"]')).not.toBeNull();
	});

	it('stays empty on the snapshot of the current version, and when versions.json is missing', async () => {
		manifests['/banner-current/versions.json'] = [{ id: '0.11', current: true }];
		history.replaceState(null, '', '/0.11/docs/core/routing');
		const current = render(
			`<docs-version-banner manifest-url="/banner-current/versions.json" base-path="/0.11" snapshot="0.11"></docs-version-banner>`,
		);
		await expect.poll(() => vi.mocked(fetch).mock.calls.length).toBe(1);
		await manifestHandled(current, '/banner-current/versions.json');
		expect(current.innerHTML).not.toContain('role="alert"');

		const missing = render(
			`<docs-version-banner manifest-url="/banner-missing/versions.json" base-path="/0.11" snapshot="0.10"></docs-version-banner>`,
		);
		await expect.poll(() => vi.mocked(fetch).mock.calls.length).toBe(2);
		await manifestHandled(missing, '/banner-missing/versions.json');
		expect(missing.innerHTML).not.toContain('role="alert"');
	});
});

describe('the version picker', () => {
	it('lists versions released after the snapshot was built, from versions.json, each linking the same page', async () => {
		manifests['/picker/versions.json'] = [{ id: '0.11', current: true }, { id: '0.10' }];
		history.replaceState(null, '', '/repo/0.10/docs/core/routing');
		const picker = render(
			`<docs-version-picker manifest-url="/picker/versions.json" base-path="/repo/0.10" site-base-path="/repo" snapshot="0.10" label="Version"></docs-version-picker>`,
		);

		await expect.poll(() => picker.querySelectorAll('[role="menuitem"]').length).toBe(2);
		const items = [...picker.querySelectorAll('[role="menuitem"]')].map((item) => ({
			label: item.textContent,
			value: item.getAttribute('data-value'),
			current: item.getAttribute('aria-current'),
		}));
		expect(items).toEqual([
			{ label: '0.11', value: '/repo/docs/core/routing/', current: null },
			{ label: '0.10', value: '/repo/0.10/docs/core/routing/', current: 'page' },
		]);
		expect(picker.querySelector('[data-ref="trigger"]')?.getAttribute('aria-label')).toBe('Version: 0.10');
	});

	it('links each version in the file page format when the build sets it', async () => {
		stubPageFormat('file');
		manifests['/picker-file/versions.json'] = [{ id: '0.11', current: true }, { id: '0.10' }];
		history.replaceState(null, '', '/0.10/docs/core/routing/');
		const picker = render(
			`<docs-version-picker manifest-url="/picker-file/versions.json" base-path="/0.10" site-base-path="" snapshot="0.10"></docs-version-picker>`,
		);

		await expect.poll(() => picker.querySelectorAll('[role="menuitem"]').length).toBe(2);
		expect(
			[...picker.querySelectorAll('[role="menuitem"]')].map((item) => item.getAttribute('data-value')),
		).toEqual(['/docs/core/routing', '/0.10/docs/core/routing']);
	});

	it('renders nothing while there is no versions.json', async () => {
		const picker = render(
			`<docs-version-picker manifest-url="/picker-missing/versions.json"></docs-version-picker>`,
		);

		await expect.poll(() => vi.mocked(fetch).mock.calls.length).toBe(1);
		await manifestHandled(picker, '/picker-missing/versions.json');
		expect(picker.querySelector('rui-menu-button')).toBeNull();
	});
});
