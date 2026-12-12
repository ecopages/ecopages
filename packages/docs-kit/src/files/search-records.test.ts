import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { defineDocs } from '../config/define-docs.ts';
import type { ExtractedDoc } from '../extract/extract-doc.ts';
import { toSearchRecords } from './search-records.ts';

const docs = defineDocs({
	site: { title: 'Example', description: 'An example product.' },
	collection: { contentDir: 'content/docs', schema: z.object({ title: z.string() }) },
	sections: { guides: { title: 'Guides' } },
});

const extracted = (fields: Partial<ExtractedDoc>): ExtractedDoc => ({
	slug: 'guides/intro',
	title: 'Intro',
	markdown: '',
	sections: [],
	...fields,
});

describe('toSearchRecords', () => {
	it('links each record under the app basePath', () => {
		vi.stubEnv('__ECOPAGES_BASE_PATH__', '/repo');
		const records = toSearchRecords(
			docs,
			{ slug: 'guides/intro', segments: ['guides', 'intro'], title: 'Intro' },
			extracted({ sections: [{ id: 'setup', depth: 2, heading: 'Setup', text: 'Install it.' }] }),
		);

		expect(records.map(({ url, anchor }) => [url, anchor])).toEqual([['/repo/docs/guides/intro/', 'setup']]);
	});

	it('links the records of a section landing page to /docs/<section>, under its section', () => {
		const records = toSearchRecords(
			docs,
			{ slug: 'guides/index', segments: ['guides', 'index'], title: 'Guides overview' },
			extracted({ slug: 'guides/index', title: 'Guides overview', description: 'Every guide.' }),
		);

		expect(records).toMatchObject([{ id: 'guides/index', url: '/docs/guides/', section: 'Guides' }]);
	});

	it("carries the label of the page's badge on every record of the page", () => {
		const records = toSearchRecords(
			docs,
			{ slug: 'guides/intro', segments: ['guides', 'intro'], title: 'Intro', badge: 'deprecated' },
			extracted({
				description: 'Old.',
				sections: [{ id: 'setup', depth: 2, heading: 'Setup', text: 'Install it.' }],
			}),
		);

		expect(records.map((record) => record.badge)).toEqual(['Deprecated', 'Deprecated']);
	});

	it('searches the description with the text before the first heading, at the top of the page', () => {
		const records = toSearchRecords(
			docs,
			{ slug: 'guides/intro', segments: ['guides', 'intro'], title: 'Intro' },
			extracted({
				description: 'Start here.',
				sections: [
					{ id: '', depth: 1, heading: 'Intro', text: 'Welcome.' },
					{ id: 'setup', depth: 2, heading: 'Setup', text: 'Install it.' },
				],
			}),
		);

		expect(records).toEqual([
			{
				id: 'guides/intro',
				url: '/docs/guides/intro/',
				anchor: '',
				page: 'Intro',
				heading: 'Intro',
				text: 'Start here.\n\nWelcome.',
				section: 'Guides',
			},
			{
				id: 'guides/intro#setup',
				url: '/docs/guides/intro/',
				anchor: 'setup',
				page: 'Intro',
				heading: 'Setup',
				text: 'Install it.',
				section: 'Guides',
			},
		]);
	});

	it('gives a page that starts with a heading a top record for its description, and names an undeclared section by its segment', () => {
		const records = toSearchRecords(
			docs,
			{ slug: 'extras/faq', segments: ['extras', 'faq'], title: 'FAQ' },
			extracted({
				title: 'FAQ',
				description: 'Common questions.',
				sections: [{ id: 'why', depth: 2, heading: 'Why', text: 'Because.' }],
			}),
		);

		expect(records.map(({ anchor, text, section }) => ({ anchor, text, section }))).toEqual([
			{ anchor: '', text: 'Common questions.', section: 'extras' },
			{ anchor: 'why', text: 'Because.', section: 'extras' },
		]);
	});

	it('gives a page with neither a description nor intro text no top record', () => {
		const records = toSearchRecords(
			docs,
			{ slug: 'guides/intro', segments: ['guides', 'intro'], title: 'Intro' },
			extracted({ sections: [{ id: 'setup', depth: 2, heading: 'Setup', text: 'Install it.' }] }),
		);

		expect(records.map((record) => record.anchor)).toEqual(['setup']);
	});

	it('keeps a top record for a page with no text, so its title still finds it', () => {
		const records = toSearchRecords(
			docs,
			{ slug: 'guides/api', segments: ['guides', 'api'], title: 'API' },
			extracted({ slug: 'guides/api', title: 'API' }),
		);

		expect(records).toEqual([
			{
				id: 'guides/api',
				url: '/docs/guides/api/',
				anchor: '',
				page: 'API',
				heading: 'API',
				text: '',
				section: 'Guides',
			},
		]);
	});
});
