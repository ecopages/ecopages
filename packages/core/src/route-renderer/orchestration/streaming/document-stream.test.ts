import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDocumentStream } from './document-stream.ts';
import { ClientDisconnectedError, CLOSING_FRAMES_MS, RenderLifetime, RenderTimeLimitError } from './render-lifetime.ts';
import type { LateFrame } from '../../../types/streamed-render.ts';

const SHELL = '<html><body><p>Loading</p></body></html>';
const PENDING = new Promise<never>(() => {});
const frame = (html: string): LateFrame => ({ before: '<template>', html, after: '</template><script></script>' });

function setup(source: AsyncIterable<LateFrame> | ((lifetime: RenderLifetime) => AsyncIterable<LateFrame>)) {
	const logger = { warn: vi.fn(), error: vi.fn() };
	const lifetime = new RenderLifetime({ pageName: 'src/pages/report.tsx', timeLimitMs: 10_000, logger });
	const frames = typeof source === 'function' ? source(lifetime) : source;
	const reader = createDocumentStream({ shell: SHELL, frames }, { lifetime }).getReader();
	const decoder = new TextDecoder();
	const read = async () => {
		const { done, value } = await reader.read();
		return done ? undefined : decoder.decode(value);
	};
	const readRest = async () => {
		let html = '';
		for (let chunk = await read(); chunk !== undefined; chunk = await read()) html += chunk;
		return html;
	};
	return { logger, lifetime, reader, read, readRest };
}

describe('createDocumentStream', () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it('sends the shell without its closing tags before any late content settles', async () => {
		const content = Promise.withResolvers<LateFrame>();
		const { read, readRest } = setup(
			(async function* () {
				yield await content.promise;
			})(),
		);

		expect(await read()).toBe('<html><body><p>Loading</p>');
		content.resolve(frame('<p>Ready</p>'));
		expect(await readRest()).toBe('<template><p>Ready</p></template><script></script></body></html>');
	});

	it('sends each frame in the order it is read, with its parts together', async () => {
		const { read, readRest } = setup(
			(async function* () {
				yield frame('outer');
				yield { before: '<script>data()</script>', html: '', after: '' };
				yield frame('inner');
			})(),
		);

		await read();
		expect(await readRest()).toBe(
			'<template>outer</template><script></script><script>data()</script><template>inner</template><script></script></body></html>',
		);
	});

	it('cuts the shell at its closing tags after a letter whose lower case is longer', async () => {
		const reader = createDocumentStream(
			{
				shell: '<html><body><p>İstanbul</p></BODY></html>',
				frames: (async function* () {
					yield frame('late');
				})(),
			},
			{
				lifetime: new RenderLifetime({
					pageName: 'page',
					timeLimitMs: 10_000,
					logger: { warn: vi.fn(), error: vi.fn() },
				}),
			},
		);

		expect(await new Response(reader).text()).toBe(
			'<html><body><p>İstanbul</p><template>late</template><script></script></BODY></html>',
		);
	});

	it('finds the closing tag beside a script and a comment that hold its text or a comment opener', async () => {
		const stream = createDocumentStream(
			{
				shell: '<html><body><script>a = "<!--" + "</body>"</script></body></html><!-- ends </body> -->',
				frames: (async function* () {
					yield frame('late');
				})(),
			},
			{
				lifetime: new RenderLifetime({
					pageName: 'page',
					timeLimitMs: 10_000,
					logger: { warn: vi.fn(), error: vi.fn() },
				}),
			},
		);

		expect(await new Response(stream).text()).toBe(
			'<html><body><script>a = "<!--" + "</body>"</script><template>late</template><script></script></body></html><!-- ends </body> -->',
		);
	});

	it('logs nothing more for a boundary whose error wraps the time limit', async () => {
		vi.useFakeTimers();
		const logger = { warn: vi.fn(), error: vi.fn() };
		const lifetime = new RenderLifetime({ pageName: 'page', timeLimitMs: 10, logger });

		await vi.advanceTimersByTimeAsync(10);
		const aborted = new Error('The operation was aborted', { cause: lifetime.signal.reason });
		lifetime.reportError(aborted);
		lifetime.reportError(new Error('Loading the report failed', { cause: aborted }));
		lifetime.reportError(new Error('unrelated'));

		expect(logger.warn).toHaveBeenCalledOnce();
		expect(logger.error).toHaveBeenCalledExactlyOnceWith(expect.any(String), new Error('unrelated'));
	});

	it('logs a throw with the Page name and still closes the document', async () => {
		const failure = new Error('database down');
		const { logger, readRest } = setup(
			(async function* () {
				yield frame('first');
				throw failure;
			})(),
		);

		expect(await readRest()).toMatch(/first.*<\/body><\/html>$/);
		expect(logger.error).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('src/pages/report.tsx'), failure);
	});

	it('accepts closing frames after the time limit, then closes with one warning', async () => {
		let reason: unknown;
		const { logger, readRest } = setup(async function* (lifetime) {
			await new Promise((resolve) => lifetime.signal.addEventListener('abort', resolve));
			reason = lifetime.signal.reason;
			lifetime.reportError(reason);
			yield { before: '<script>retry()</script>', html: '', after: '' };
			await PENDING;
		});

		const rest = readRest();
		await vi.advanceTimersByTimeAsync(10_000 + CLOSING_FRAMES_MS);

		expect(await rest).toBe('<html><body><p>Loading</p><script>retry()</script></body></html>');
		expect(reason).toBeInstanceOf(RenderTimeLimitError);
		expect(logger.warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('src/pages/report.tsx'));
		expect(logger.error).not.toHaveBeenCalled();
	});

	it('does not count a slow client against the time limit', async () => {
		const { logger, readRest } = setup(
			(async function* () {
				yield frame('first');
				yield frame('second');
			})(),
		);

		await vi.advanceTimersByTimeAsync(60_000);

		expect(await readRest()).toMatch(/first.*second.*<\/body><\/html>$/);
		expect(logger.warn).not.toHaveBeenCalled();
	});

	it('aborts the render, closes the sequence and logs nothing when the client disconnects', async () => {
		const returned = vi.fn(async () => ({ done: true as const, value: undefined }));
		const { lifetime, logger, read, reader } = setup({
			[Symbol.asyncIterator]: () => ({ next: () => PENDING, return: returned }),
		});

		await read();
		await reader.cancel();
		lifetime.reportError(new Error('query aborted'));
		await vi.advanceTimersByTimeAsync(60_000);

		expect(lifetime.signal.reason).toBeInstanceOf(ClientDisconnectedError);
		expect(returned).toHaveBeenCalledOnce();
		expect(logger.warn).not.toHaveBeenCalled();
		expect(logger.error).not.toHaveBeenCalled();
	});

	it('logs nothing more when the client disconnects after the time limit', async () => {
		const closing = Promise.withResolvers<LateFrame>();
		const { logger, read, reader } = setup(
			(async function* () {
				yield await closing.promise;
			})(),
		);

		await read();
		await vi.advanceTimersByTimeAsync(10_000);
		await reader.cancel();
		closing.resolve(frame('too late'));
		await vi.advanceTimersByTimeAsync(CLOSING_FRAMES_MS);

		expect(logger.warn).toHaveBeenCalledOnce();
		expect(logger.error).not.toHaveBeenCalled();
	});
});
