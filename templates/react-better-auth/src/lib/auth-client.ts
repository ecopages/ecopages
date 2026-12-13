import { withBasePath } from '@ecopages/core';
import { createAuthClient } from 'better-auth/react';

export const authClient = createAuthClient({
	baseURL: new URL(
		withBasePath('/api/auth'),
		typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000',
	).href,
});
