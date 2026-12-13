'use client';

import { withBasePath } from '@ecopages/core';
import { authClient } from '@/lib/auth-client';
import type { ReactNode } from 'react';
import type { Session } from '@/handlers/auth.server';
import './auth-nav.css';

/** The part of the server session the nav needs: whether a user is signed in. */
export type AuthNavSession = Pick<Session, 'user'>;

type AuthNavProps = {
	initialSession?: AuthNavSession | null;
};

export function AuthNav({ initialSession }: AuthNavProps): ReactNode {
	const { data: clientSession, isPending } = authClient.useSession();

	if (isPending && !initialSession) {
		return null;
	}

	const session = clientSession ?? initialSession;

	if (session?.user) {
		return (
			<div className="auth-nav">
				<a href={withBasePath('/dashboard/')} className="btn btn-ghost">
					Dashboard
				</a>
				<button
					type="button"
					className="btn btn-outline h-9 px-3"
					aria-label="Sign out"
					onClick={async () => {
						await authClient.signOut();
						window.location.assign(withBasePath('/'));
					}}
				>
					Sign out
				</button>
			</div>
		);
	}

	return (
		<div className="auth-nav">
			<a href={withBasePath('/login/')} className="auth-nav__link">
				Sign in
			</a>
			<a href={withBasePath('/signup/')} className="btn btn-primary h-9 px-3">
				Sign up
			</a>
		</div>
	);
}
