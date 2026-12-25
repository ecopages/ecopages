import type { PageQuery } from '@ecopages/core';

const OAUTH_ERROR_MESSAGES: Record<string, string> = {
	account_not_linked: 'This email already has an account. Sign in with your email and password instead.',
	unable_to_link_account: 'GitHub could not be linked to this account.',
	access_denied: 'GitHub sign-in was cancelled.',
	invalid_code: 'GitHub sign-in expired. Try again.',
	signup_disabled: 'GitHub sign-up is disabled.',
};

function firstQueryValue(value: string | string[] | null | undefined): string | undefined {
	if (Array.isArray(value)) {
		return value[0];
	}

	return value ?? undefined;
}

/**
 * Maps Better Auth OAuth callback query params to a user-facing message.
 *
 * @remarks
 * After GitHub returns, Better Auth redirects to `errorCallbackURL?error=...`.
 * Only messages from this file are shown: the query, `error_description` included, can hold any text a link puts there.
 */
export function messageForOAuthError(query?: PageQuery | URLSearchParams | null): string | null {
	if (!query) {
		return null;
	}

	const code = query instanceof URLSearchParams ? query.get('error') : firstQueryValue(query.error);
	if (!code) {
		return null;
	}

	return Object.hasOwn(OAUTH_ERROR_MESSAGES, code) ? OAUTH_ERROR_MESSAGES[code] : 'GitHub sign-in failed. Try again.';
}

/**
 * Drops OAuth error params from the address bar after the message has been shown.
 */
export function clearOAuthErrorParams(): void {
	const url = new URL(window.location.href);
	if (!url.searchParams.has('error')) {
		return;
	}

	url.searchParams.delete('error');
	url.searchParams.delete('error_description');
	window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
}
