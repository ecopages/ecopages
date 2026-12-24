import { isProductionRuntime } from '@ecopages/core';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { db } from './db.server';

/** Secrets that earlier versions of this app published in `.env.example` and in this file. */
const PUBLISHED_SECRETS = ['change-me-to-at-least-32-characters', 'eco-blog-dev-secret-at-least-32-chars'];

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

export const auth = betterAuth({
	secret: resolveAuthSecret(),
	baseURL: process.env.BETTER_AUTH_URL ?? process.env.ECOPAGES_BASE_URL ?? 'http://localhost:3000',
	database: drizzleAdapter(db, { provider: 'sqlite' }),
	emailAndPassword: { enabled: true },
});

export type Session = typeof auth.$Infer.Session;
