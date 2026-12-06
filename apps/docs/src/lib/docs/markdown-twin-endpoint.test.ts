import { describe, expect, it, vi } from 'vitest';

vi.mock('ecopages:content/docs', () => ({
	entries: [
		{ slug: 'core/routing', segments: ['core', 'routing'] },
		{ slug: 'server/endpoint-files', segments: ['server', 'endpoint-files'], llms: undefined },
		{ slug: 'core/hidden', segments: ['core', 'hidden'], llms: false },
	],
}));

const { GET, paths } = await import('../../pages/docs/[...slug].md.api.ts');

describe('the docs Markdown twin endpoint', () => {
	it('lists the pages that are not excluded from llms.txt, and leaves out `llms: false`', () => {
		expect(paths()).toEqual([
			{ params: { slug: ['core', 'routing'] } },
			{ params: { slug: ['server', 'endpoint-files'] } },
		]);
	});

	it.each([
		['a page with `llms: false`', ['core', 'hidden']],
		['a slug no page has', ['core', 'missing']],
	])('answers 404 for %s', async (_name, slug) => {
		const response = await GET.handler({ params: { slug } } as never);

		expect(response.status).toBe(404);
	});
});
