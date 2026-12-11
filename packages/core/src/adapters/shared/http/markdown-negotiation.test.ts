import { describe, expect, it } from 'vitest';
import { withVaryAccept } from './markdown-negotiation.ts';
import { prefersMarkdown } from './prefers-markdown.ts';
import { createFileResponse, isFileResponse } from './dist-file-handler.ts';

describe('prefersMarkdown', () => {
	it.each([
		['a missing header', null, false],
		['an empty header', '', false],
		[
			'a browser Accept that lists HTML first',
			'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
			false,
		],
		['HTML alone', 'text/html', false],
		['Markdown alone', 'text/markdown', true],
		['a media type in another case', 'TEXT/Markdown', true],
		['Markdown and HTML at the same quality', 'text/markdown, text/html', false],
		['Markdown above HTML', 'text/markdown, text/html;q=0.9', true],
		['Markdown below HTML', 'text/markdown;q=0.5, text/html', false],
		['both at the same fractional quality', 'text/markdown;q=0.8, text/html;q=0.8', false],
		['the highest of a repeated media type', 'text/markdown;q=0.2, text/markdown;q=0.9, text/html;q=0.5', true],
		['Markdown among unrelated types', 'application/json, text/markdown', true],
		['a bare wildcard', '*/*', false],
		['a text wildcard', 'text/*', false],
		['Markdown above a wildcard that stands for HTML', 'text/markdown, */*;q=0.1', true],
		['HTML refused by q=0 with a wildcard that allows Markdown', 'text/html;q=0, */*', true],
		['Markdown refused by q=0', 'text/markdown;q=0', false],
		['Markdown refused by q=0 beside a wildcard', 'text/markdown;q=0, */*', false],
		['an out-of-range quality, which is ignored', 'text/markdown;q=2, text/html;q=0.5', false],
		['a quality that is not a number, which is ignored', 'text/markdown;q=high', false],
		['a quoted parameter holding a comma', 'text/markdown;profile="a,b"', true],
	])('%s', (_name, accept, expected) => {
		expect(prefersMarkdown(accept)).toBe(expected);
	});
});

describe('withVaryAccept', () => {
	it('adds Vary: Accept and keeps the status and body', async () => {
		const response = withVaryAccept(new Response('body', { status: 201, statusText: 'Created' }));

		expect(response.headers.get('Vary')).toBe('Accept');
		expect(response.status).toBe(201);
		expect(response.statusText).toBe('Created');
		expect(await response.text()).toBe('body');
	});

	it('appends to a Vary the response already has', () => {
		const response = withVaryAccept(new Response(null, { headers: { Vary: 'Origin' } }));

		expect(response.headers.get('Vary')).toBe('Origin, Accept');
	});

	it.each(['Accept', 'accept-encoding, ACCEPT', '*'])('returns the same response when Vary is %s', (vary) => {
		const original = new Response(null, { headers: { Vary: vary } });

		expect(withVaryAccept(original)).toBe(original);
	});

	it('does not take Accept-Encoding for Accept', () => {
		const response = withVaryAccept(new Response(null, { headers: { Vary: 'Accept-Encoding' } }));

		expect(response.headers.get('Vary')).toBe('Accept-Encoding, Accept');
	});

	it('keeps a file response a file response, so the dev pipeline still leaves its bytes alone', () => {
		const file = createFileResponse(
			new Request('http://localhost/notes/intro.html'),
			'notes/intro.html',
			Buffer.from('<p>intro</p>'),
			{
				watchMode: true,
			},
		);

		const response = withVaryAccept(file);

		expect(response.headers.get('Vary')).toBe('Accept');
		expect(isFileResponse(response)).toBe(true);
	});
});
