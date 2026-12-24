import '@ecopages/radiant/server/install-ssr-runtime';
import { renderToString } from '@ecopages/jsx/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CodeTabs } from '@ecopages/docs-kit/code-tabs';
import { defineDocs } from '@ecopages/docs-kit/config';
import { docsLayout } from '@ecopages/docs-kit/layouts';
import { DOCS_PAGE_TAGS } from './rendered-tags.test-support.ts';

beforeEach(() => vi.stubEnv('__ECOPAGES_BASE_PATH__', ''));

const docs = defineDocs({
	site: {
		title: 'Example',
		description: 'An example product.',
		nav: [{ label: 'Docs', href: '/docs/guides/intro' }],
		social: [{ label: 'GitHub', href: 'https://github.com/example/example', icon: 'github' }],
	},
	sections: { guides: { title: 'Guides' } },
});

describe('a docs page', () => {
	it('renders exactly the custom elements the browser test checks are defined', async () => {
		const nav = docs.nav([
			{ slug: 'guides/intro', segments: ['guides', 'intro'], title: 'Intro' },
			{ slug: 'guides/setup', segments: ['guides', 'setup'], title: 'Setup' },
		]);
		const html = await renderToString(
			docsLayout(docs, { nav })({
				currentPath: '/docs/guides/setup/',
				markdownTwin: '/docs/guides/setup.md',
				children: CodeTabs({
					name: 'install',
					tabs: [
						{ id: 'npm', label: 'npm', code: 'npm i' },
						{ id: 'pnpm', label: 'pnpm', code: 'pnpm add' },
					],
				}),
			}),
		);
		const tags = new Set([...html.matchAll(/<([a-z][a-z0-9]*-[a-z0-9-]*)[\s>]/gu)].map((match) => match[1]!));

		expect([...tags].sort()).toEqual([...DOCS_PAGE_TAGS]);
	});
});
