import { createGuard } from '@ecopages/core';
import { HttpError } from '@ecopages/core/errors';

/** The demo's sign-in: a cookie the page sets itself, `ana.editor` or `ben.customer`. */
const readUser = (request: Request) => {
	const [, name, role] = /(?:^|; )demo-user=(\w+)\.(\w+)/.exec(request.headers.get('cookie') ?? '') ?? [];
	return name ? { name, role } : undefined;
};

export const requireUser = createGuard((context, next) => {
	const user = readUser(context.request);
	if (!user) throw HttpError.Unauthorized();
	return next({ user });
});

export const requireEditor = createGuard((context, next) => {
	const user = readUser(context.request);
	if (!user) throw HttpError.Unauthorized();
	if (user.role !== 'editor') throw HttpError.Forbidden();
	return next({ user });
});
