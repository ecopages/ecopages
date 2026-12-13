import '@ecopages/radiant/server/install-ssr-runtime';
import { renderToString } from '@ecopages/jsx/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineDocs, type DefineDocsOptions } from '@ecopages/docs-kit/config';
import { BaseLayout, DocsSeo } from '@ecopages/docs-kit/layouts';

const origin = 'https://docs.test';
const base = {
	site: { title: 'Example', description: 'An example product.' },
	sections: { core: { title: 'Core' } },
} satisfies DefineDocsOptions;
const versioned = defineDocs({ ...base, features: { versions: true }, labels: { currentVersion: 'Go current' } });

/** The opening tag of the first `<tag>` in `html`, or `''` when there is none. */
const openingTag = (html: string, tag: string) => new RegExp(`<${tag}\\b[^>]*>`, 'u').exec(html)?.[0] ?? '';

const page = (docs = versioned) => renderToString(BaseLayout({ docs, children: 'Body' }));
const canonical = (docs = versioned) =>
	renderToString(DocsSeo({ docs, metadata: { title: 'Routing', description: 'D', url: '/docs/core/routing' } }));

beforeEach(() => vi.stubEnv('__ECOPAGES_BASE_URL__', origin));
afterEach(() => vi.unstubAllEnvs());

describe('a snapshot', () => {
	beforeEach(() => vi.stubEnv('__ECOPAGES_BASE_PATH__', '/0.10'));

	it('points its canonical link to the same page on the current docs', async () => {
		expect(await canonical()).toContain(`<link rel="canonical" href="${origin}/docs/core/routing/"`);
	});

	it('renders the version banner and the picker, with the manifest at the site root and the labels', async () => {
		const html = await page();

		const banner = openingTag(html, 'docs-version-banner');
		for (const attribute of [
			'manifest-url="/versions.json"',
			'base-path="/0.10"',
			'snapshot="0.10"',
			'current-label="Go current"',
		]) {
			expect(banner).toContain(attribute);
		}
		expect(openingTag(html, 'docs-version-picker')).toContain('snapshot="0.10"');
	});
});

describe('the current docs', () => {
	beforeEach(() => vi.stubEnv('__ECOPAGES_BASE_PATH__', '/repo'));

	it('keep the canonical link on the page itself and render the picker, but no banner', async () => {
		const html = await page();

		expect(await canonical()).toContain(`<link rel="canonical" href="${origin}/repo/docs/core/routing/"`);
		expect(openingTag(html, 'docs-version-picker')).toContain('manifest-url="/repo/versions.json"');
		expect(html).not.toContain('<docs-version-banner');
	});
});

describe('a site without the versions feature', () => {
	it('renders neither the picker nor the banner', async () => {
		vi.stubEnv('__ECOPAGES_BASE_PATH__', '/0.10');
		const html = await page(defineDocs(base));

		expect(html).not.toContain('docs-version-');
	});
});
