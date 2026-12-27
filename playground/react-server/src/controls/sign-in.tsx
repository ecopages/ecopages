const signIn = (user: string) => (document.cookie = `demo-user=${user}; path=/; samesite=lax`);

export function SignIn() {
	return (
		<p>
			<button type="button" onClick={() => signIn('ana.editor')}>
				Sign in as Ana, an editor
			</button>
			<button type="button" onClick={() => signIn('ben.customer')}>
				Sign in as Ben, a customer
			</button>
			<button type="button" onClick={() => (document.cookie = 'demo-user=; path=/; max-age=0')}>
				Sign out
			</button>
		</p>
	);
}
