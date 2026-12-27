import { afterEach, expect, it, vi } from 'vitest';
import { commitNavigationPage } from '@ecopages/core/client';
import { readDevManifestFromDocument, updateDevManifestInDocument } from '../api/dev-manifest.ts';
import { DEV_MANIFEST_ELEMENT_ID, type EcoDevManifest } from '../api/manifest-contract.ts';
import { EcoDevToolbar } from './eco-dev-toolbar.tsx';

function manifestOf(route: string, integration: string): EcoDevManifest {
	return { route, integration, vendorUrls: [`/assets/vendors/${integration}.js`], devTransformUrls: [] };
}

function pageDocument(manifest: EcoDevManifest): Document {
	const page = new DOMParser().parseFromString(`<head>${document.head.innerHTML}</head><body></body>`, 'text/html');
	updateDevManifestInDocument(manifest, page);
	return page;
}

/** Commits a navigation as React router does: its swap renders into the page root and leaves the rest of the body. */
function navigate(manifest: EcoDevManifest, swap: () => boolean) {
	return commitNavigationPage({
		url: new URL('/next', location.href),
		direction: 'forward',
		newDocument: pageDocument(manifest),
		isStale: () => false,
		viewTransitionsEnabled: false,
		includeBodyScripts: false,
		swap,
	});
}

afterEach(() => {
	document.querySelector('eco-dev-toolbar')?.remove();
	document.getElementById(DEV_MANIFEST_ELEMENT_ID)?.remove();
});

it('shows the manifest of the new page after a client navigation that keeps the body', async () => {
	updateDevManifestInDocument(manifestOf('/pages/first.tsx', 'react'));
	const toolbar = EcoDevToolbar.mount();
	await vi.waitFor(() => expect(toolbar.querySelector('button[aria-label="Navigation"]')).not.toBeNull());
	toolbar.querySelector<HTMLButtonElement>('button[aria-label="Navigation"]')!.click();
	await vi.waitFor(() => expect(toolbar.querySelector('eco-dev-toolbar-navigation')?.textContent).toContain('react'));

	const next = manifestOf('/pages/second.tsx', 'next-integration');
	expect(await navigate(next, () => true)).toBe('committed');

	expect(document.querySelectorAll(`#${DEV_MANIFEST_ELEMENT_ID}`)).toHaveLength(1);
	expect(readDevManifestFromDocument()).toEqual(next);
	await vi.waitFor(() =>
		expect(toolbar.querySelector('eco-dev-toolbar-navigation')?.textContent).toContain('next-integration'),
	);
});

it('keeps the manifest of the current page when the navigation is not committed', async () => {
	const current = manifestOf('/pages/first.tsx', 'react');
	updateDevManifestInDocument(current);
	EcoDevToolbar.mount();

	expect(await navigate(manifestOf('/pages/second.tsx', 'next-integration'), () => false)).toBe('stale');

	expect(readDevManifestFromDocument()).toEqual(current);
});
