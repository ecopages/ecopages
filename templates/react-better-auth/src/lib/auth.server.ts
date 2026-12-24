import { isProductionRuntime } from '@ecopages/core';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { db } from './db.server';
import { siteBasePath } from './site-origin';

const baseUrl = (process.env.BETTER_AUTH_URL ?? process.env.ECOPAGES_BASE_URL ?? 'http://localhost:3000').replace(
	/\/+$/u,
	'',
);
const githubClientId = process.env.GITHUB_CLIENT_ID;
const githubClientSecret = process.env.GITHUB_CLIENT_SECRET;

export const isGithubAuthEnabled = Boolean(githubClientId && githubClientSecret);

/** Secrets that earlier versions of this app published in `.env.example` and in this file. */
const PUBLISHED_SECRETS = ['your-secret-at-least-32-characters-long', 'dev-secret-min-32-chars-required!!'];

/**
 * The secret that signs sessions.
 *
 * @remarks
 * Development works without one. A production build or server without its own secret stops here, because anyone who
 * knows the secret can sign in as any user.
 */
function resolveAuthSecret(): string {
	const secret = process.env.BETTER_AUTH_SECRET;
	if (secret && secret.length >= 32 && !PUBLISHED_SECRETS.includes(secret)) return secret;
	if (isProductionRuntime()) {
		throw new Error(
			'Set BETTER_AUTH_SECRET to a random value of at least 32 characters. Create one with `openssl rand -base64 32`.',
		);
	}
	return secret || 'development-only-secret-never-used-in-production';
}

if (!isGithubAuthEnabled) {
	console.warn(
		'GitHub sign-in is off. Set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in .env. If you only want password login, remove the GitHub warning in social-sign-in.tsx.',
	);
}

export const auth = betterAuth({
	secret: resolveAuthSecret(),
	baseURL: baseUrl,
	basePath: `${siteBasePath}/api/auth`,
	database: drizzleAdapter(db, {
		provider: 'sqlite',
	}),
	emailAndPassword: {
		enabled: true,
	},
	onAPIError: {
		errorURL: `${baseUrl}${siteBasePath}/login/`,
	},
	/** Someone could sign up with another person's address, so GitHub links only to an account with a verified email. */
	account: {
		accountLinking: {
			requireLocalEmailVerified: true,
			trustedProviders: isGithubAuthEnabled ? ['github'] : [],
		},
	},
	...(isGithubAuthEnabled
		? {
				socialProviders: {
					github: {
						clientId: githubClientId as string,
						clientSecret: githubClientSecret as string,
					},
				},
			}
		: {}),
});
