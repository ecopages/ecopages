import { describe, expect, it } from 'vitest';
import { HttpError } from '@ecopages/core/errors';
import { fromLitStaticRenderErrorMessage, toLitStaticRenderErrorMessage } from '../lit-static-render-error.ts';

describe('Lit static render worker errors', () => {
	it('keeps the status of an HttpError across the worker boundary', () => {
		const message = toLitStaticRenderErrorMessage(HttpError.NotFound('No such post'), '7');
		const rebuilt = fromLitStaticRenderErrorMessage(structuredClone(message)) as HttpError;

		expect(message).toMatchObject({ type: 'error', id: '7', status: 404, message: 'No such post' });
		expect(rebuilt instanceof HttpError).toBe(true);
		expect(rebuilt).toMatchObject({ status: 404, message: 'No such post' });
		expect(rebuilt.cause).toMatchObject({ name: 'HttpError', message: 'No such post' });
	});

	it('rebuilds other errors as plain errors without a status', () => {
		const message = toLitStaticRenderErrorMessage(new TypeError('boom'));
		const rebuilt = fromLitStaticRenderErrorMessage(message) as Error;

		expect(message.status).toBeUndefined();
		expect(rebuilt instanceof HttpError).toBe(false);
		expect(rebuilt.message).toBe('boom');
		expect(rebuilt.cause).toMatchObject({ name: 'TypeError', message: 'boom' });
	});

	it('reports a thrown non-error value as its string form', () => {
		expect(toLitStaticRenderErrorMessage('nope')).toMatchObject({ type: 'error', message: 'nope' });
	});

	it('rebuilds a thrown Response without a status as an error, since none can be made with status 0', () => {
		const rebuilt = fromLitStaticRenderErrorMessage(
			structuredClone(toLitStaticRenderErrorMessage(Response.error(), '7')),
		);

		expect(rebuilt).toMatchObject({ message: 'The Page threw a Response without a status' });
	});

	it('keeps the status and headers of a thrown Response, also of one that was read', async () => {
		const thrown = new Response('Moved', { status: 307, headers: { Location: '/new' } });
		await thrown.text();
		const rebuilt = fromLitStaticRenderErrorMessage(structuredClone(toLitStaticRenderErrorMessage(thrown)));

		if (!(rebuilt instanceof Response)) throw rebuilt;
		expect(rebuilt.status).toBe(307);
		expect(rebuilt.headers.get('Location')).toBe('/new');
	});
});
