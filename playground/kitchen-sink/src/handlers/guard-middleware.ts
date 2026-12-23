import { createMiddleware } from '@ecopages/core';
import { HttpError } from '@ecopages/core/errors';
import { guardRedirectHref } from '@/data/guard-cases';

/**
 * Answers each case of the guards demo as a real guard would: an `HttpError` renders the error Page of its status,
 * any other error renders the 500 Page, and a returned `Response` is sent as it is.
 */
export const guardMiddleware = createMiddleware((ctx, next) => {
	switch (new URL(ctx.request.url).searchParams.get('case')) {
		case 'invalid':
			throw HttpError.BadRequest('The guard could not read this request.');
		case 'signed-out':
			throw HttpError.Unauthorized('Sign in to open this Page.');
		case 'forbidden':
			throw HttpError.Forbidden('Your role cannot open this Page.');
		case 'conflict':
			throw HttpError.Conflict('Someone else changed this Page.');
		case 'broken':
			throw new Error('The session store is down. This failure is part of the guards demo.');
		case 'redirect':
			return ctx.response.redirect(guardRedirectHref);
		default:
			return next();
	}
});
