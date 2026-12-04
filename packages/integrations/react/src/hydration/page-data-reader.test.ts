import { describe, expect, it, afterEach } from 'vitest';
import { readPageDataDocument } from './page-data-reader.ts';

function installPageDataScript(content: string | null): void {
	const script = content === null ? null : { id: '__ECO_PAGE_DATA__', textContent: content };
	(globalThis as { document?: { getElementById: (id: string) => typeof script } }).document = {
		getElementById: (id: string) => (id === '__ECO_PAGE_DATA__' ? script : null),
	};
}

const envelope = { schemaVersion: 2, moduleUrl: '/assets/page.js', props: { slug: 'intro' } };

describe('page-data-reader', () => {
	afterEach(() => {
		delete (globalThis as { document?: unknown }).document;
	});

	it('reads the module, props, tiers and router options of an envelope', () => {
		installPageDataScript(JSON.stringify({ ...envelope, tiers: [{ user: 'Ada' }], router: { debug: true } }));

		expect(readPageDataDocument()).toEqual({
			moduleUrl: '/assets/page.js',
			props: { slug: 'intro' },
			tiers: [{ user: 'Ada' }],
			router: { debug: true },
		});
	});

	it('reads no page data from a payload that is not an envelope', () => {
		installPageDataScript(JSON.stringify({ slug: 'flat' }));
		expect(readPageDataDocument()).toEqual({ props: {} });

		installPageDataScript(JSON.stringify({ ...envelope, schemaVersion: 1 }));
		expect(readPageDataDocument()).toEqual({ props: {} });

		installPageDataScript(null);
		expect(readPageDataDocument()).toEqual({ props: {} });
	});

	it('throws a parse error with its cause when the script text is not JSON', () => {
		installPageDataScript('not json');

		expect(() => readPageDataDocument()).toThrow(
			expect.objectContaining({
				message: expect.stringContaining('not valid JSON'),
				cause: expect.any(SyntaxError),
			}),
		);
	});

	it('reads from the document it is given instead of the live one', () => {
		installPageDataScript(JSON.stringify(envelope));
		const fetched = {
			getElementById: () => ({
				id: '__ECO_PAGE_DATA__',
				textContent: JSON.stringify({ ...envelope, props: { slug: 'fetched' } }),
			}),
		} as unknown as Document;

		expect(readPageDataDocument(fetched).props).toEqual({ slug: 'fetched' });
	});

	it('omits tiers that are invalid', () => {
		installPageDataScript(JSON.stringify({ ...envelope, tiers: 'nope' }));
		expect(readPageDataDocument()).toEqual({ moduleUrl: '/assets/page.js', props: { slug: 'intro' } });
	});
});
