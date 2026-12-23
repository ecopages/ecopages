import { beforeEach, describe, expect, it } from 'vitest';
import { ApiResponseBuilder } from './api-response';

describe('ApiResponseBuilder', () => {
	let builder: ApiResponseBuilder;

	beforeEach(() => {
		builder = new ApiResponseBuilder();
	});

	describe('json()', () => {
		it('should create JSON response with correct content type and data', async () => {
			const data = { foo: 'bar' };
			const response = builder.json(data);

			expect(response.headers.get('Content-Type')).toBe('application/json; charset=utf-8');
			expect(await response.json()).toEqual(data);
			expect(response.status).toBe(200);
		});
	});

	describe('text()', () => {
		it('should create text response with correct content type and data', async () => {
			const text = 'Hello World';
			const response = builder.text(text);

			expect(response.headers.get('Content-Type')).toBe('text/plain; charset=utf-8');
			expect(await response.text()).toBe(text);
			expect(response.status).toBe(200);
		});
	});

	describe('html()', () => {
		it('should create HTML response with correct content type and data', async () => {
			const html = '<h1>Hello</h1>';
			const response = builder.html(html);

			expect(response.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
			expect(await response.text()).toBe(html);
			expect(response.status).toBe(200);
		});
	});

	describe('empty()', () => {
		it.each([204, 205, 304, 202, 200])('sends a %i without a body and keeps the headers', async (status) => {
			const response = builder.status(status).headers({ ETag: '"v1"' }).empty();

			expect(response.status).toBe(status);
			expect(response.body).toBeNull();
			expect(Object.fromEntries(response.headers)).toEqual({ etag: '"v1"' });
		});

		it('defaults to 204, and takes an explicit status', () => {
			expect(builder.empty().status).toBe(204);
			expect(builder.empty(304).status).toBe(304);
		});
	});

	describe('a status that forbids a body', () => {
		it.each([204, 205, 304])('makes the body methods throw for %i, naming empty()', (status) => {
			const expected = `Use response.status(${status}).empty() instead.`;

			expect(() => builder.status(status).text('')).toThrow(expected);
			expect(() => builder.status(status).json({})).toThrow(expected);
			expect(() => builder.status(status).html('<p></p>')).toThrow(expected);
			expect(() => builder.error('gone', status)).toThrow(expected);
		});
	});

	describe('status()', () => {
		it('should set custom status code', () => {
			const response = builder.status(404).json({ message: 'Not Found' });
			expect(response.status).toBe(404);
		});
	});

	describe('headers()', () => {
		it('should set custom headers', () => {
			const response = builder.headers({ 'X-Custom': 'Value' }).json({});
			expect(response.headers.get('X-Custom')).toBe('Value');
		});
	});

	describe('redirect()', () => {
		it('should create redirect response with location header', () => {
			const url = 'https://example.com';
			const response = builder.redirect(url);

			expect(response.headers.get('Location')).toBe(url);
			expect(response.status).toBe(302);
		});

		it('should use explicit status for redirect', () => {
			const response = builder.redirect('https://example.com', 301);
			expect(response.status).toBe(301);
		});

		it('sends the status set before, 200 included, unless it is given one', () => {
			expect(builder.status(200).redirect('https://example.com').status).toBe(200);
			expect(builder.status(200).redirect('https://example.com', 301).status).toBe(301);
		});
	});

	describe('error()', () => {
		it('should create JSON error response for object data', async () => {
			const error = { code: 'ERR_1', message: 'Error occurred' };
			const response = builder.error(error);

			expect(response.headers.get('Content-Type')).toBe('application/json; charset=utf-8');
			expect(await response.json()).toEqual({ error });
			expect(response.status).toBe(500);
		});

		it('should create text error response for string data', async () => {
			const error = 'Error occurred';
			const response = builder.error(error);

			expect(response.headers.get('Content-Type')).toBe('text/plain; charset=utf-8');
			expect(await response.text()).toBe(error);
			expect(response.status).toBe(500);
		});

		it('should use explicit status for error', () => {
			const response = builder.error('Not Found', 404);
			expect(response.status).toBe(404);
		});

		it('sends the status set before, 200 included, unless it is given one', () => {
			expect(builder.status(200).error('partial').status).toBe(200);
			expect(builder.status(200).error('partial', 404).status).toBe(404);
		});
	});
});
