import { isSignedOut } from '@/lib/signed-out';

(() => {
	const form = document.querySelector<HTMLFormElement>('#post-form');
	if (!form) return;

	const titleInput = form.querySelector<HTMLInputElement>('input[name="title"]');
	const slugInput = form.querySelector<HTMLInputElement>('input[name="slug"]');
	if (!titleInput || !slugInput) return;

	let slugWasManuallyAltered = slugInput.value.trim().length > 0;

	const slugify = (value: string) => {
		return value
			.normalize('NFKD')
			.replace(/[\u0300-\u036f]/g, '')
			.toLowerCase()
			.trim()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-+|-+$/g, '');
	};

	const syncSlugFromTitle = () => {
		if (slugWasManuallyAltered) return;
		slugInput.value = slugify(titleInput.value);
	};

	titleInput.addEventListener('input', syncSlugFromTitle);

	slugInput.addEventListener('input', () => {
		slugWasManuallyAltered = true;
	});

	syncSlugFromTitle();

	const error = form.querySelector<HTMLElement>('[data-post-error]')!;

	form.addEventListener('submit', async (event) => {
		event.preventDefault();
		error.hidden = true;

		const response = await fetch(form.action, {
			method: 'POST',
			body: new FormData(form, event.submitter),
		}).catch(() => null);

		if (response && isSignedOut(response)) {
			error.textContent = 'You are signed out. Sign in again in another tab, then save this post.';
			error.hidden = false;
			return;
		}

		if (response?.ok) {
			window.location.assign(response.url);
			return;
		}

		const body = (await response?.json().catch(() => null)) as { error?: string } | null;
		error.textContent = body?.error ?? 'The post could not be saved. Try again.';
		error.hidden = false;
	});
})();
