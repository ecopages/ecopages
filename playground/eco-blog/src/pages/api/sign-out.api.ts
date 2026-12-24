import { definePost, toPagePath } from '@ecopages/core';
import { auth } from '@/lib/auth.server';

/** Ends the session and opens the home page; a plain form posts here, so it works without JavaScript. */
export const POST = definePost({
	handler: async ({ request }) => {
		const signedOut = await auth.api.signOut({ headers: request.headers, asResponse: true });
		const headers = new Headers({ Location: toPagePath('/') });
		for (const cookie of signedOut.headers.getSetCookie()) headers.append('Set-Cookie', cookie);
		return new Response(null, { status: 303, headers });
	},
});
