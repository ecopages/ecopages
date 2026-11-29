import { describe, expect, it } from 'vitest';
import type { DocsContentEntry } from '@/content/docs';
import { renderLlmsIndex } from './llms-index';
import { docsPageHeadLinks } from './site-meta';
import { SKILL_REFERENCE_MODULES } from './skill-reference-modules';

function entry(slug: string, title: string, llms?: boolean): DocsContentEntry {
	return { slug, title, llms, segments: slug.split('/').slice(0, -1) } as unknown as DocsContentEntry;
}

describe('renderLlmsIndex', () => {
	const origin = 'https://example.test';
	const index = renderLlmsIndex(
		[
			entry('core/routing', 'Routing'),
			entry('core/hidden', 'Hidden', false),
			entry('server/endpoints', 'Endpoints'),
		],
		origin,
	);

	it('lists each page at its Markdown twin, the same URL the page advertises as its alternate', () => {
		const alternate = docsPageHeadLinks('/docs/core/routing', origin).markdownAlternate;

		expect(alternate).toBe(`${origin}/docs/core/routing.md`);
		expect(index).toContain(`- [Routing](${alternate})`);
		expect(index).toContain(`- [Endpoints](${origin}/docs/server/endpoints.md)`);
		expect(index).not.toContain('//docs');
	});

	it('leaves out a page with llms: false', () => {
		expect(index).not.toContain('Hidden');
	});

	it('links the skill index and every reference module', () => {
		expect(index).toContain(`](${origin}/skill.txt)`);
		for (const module of SKILL_REFERENCE_MODULES) {
			expect(index).toContain(`](${origin}/skill/${module.path})`);
		}
	});
});
