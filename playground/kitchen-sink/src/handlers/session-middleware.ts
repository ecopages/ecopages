import { composeMiddleware } from '@ecopages/core';
import { SESSION_TOKEN_PREFIX } from '@/data/session-token';
import { requestInfoMiddleware } from './demo-middleware';

const rolePermissions = {
	admin: ['read', 'comment', 'publish'],
	viewer: ['read', 'comment'],
};

/**
 * Two stages: the first provides the viewer role, and the second reads it to provide the permissions.
 *
 * @remarks
 * The role comes from a request header anyone can send, because this is a demo. A real app reads it from a verified
 * session.
 *
 * `sessionToken` stands for a secret. A Page reads it on the server and must not return it from `props` or from a
 * layout props factory, since a React Page sends what those return to the browser.
 */
export const sessionMiddleware = composeMiddleware(requestInfoMiddleware, (ctx, next) =>
	next({
		permissions: rolePermissions[ctx.locals.viewerRole],
		sessionToken: `${SESSION_TOKEN_PREFIX}${ctx.locals.requestInfo.requestId}`,
	}),
);
