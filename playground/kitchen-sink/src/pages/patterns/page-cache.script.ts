export {};

async function invalidate(path: string): Promise<boolean> {
	try {
		return (await fetch(path, { method: 'POST' })).ok;
	} catch {
		return false;
	}
}

document.addEventListener('click', async (event) => {
	const button =
		event.target instanceof Element
			? event.target.closest<HTMLButtonElement>('button[data-invalidate-path]')
			: null;
	if (!button) return;

	const status = document.querySelector('[data-invalidate-status]');
	if (status) status.textContent = '';
	button.disabled = true;

	const invalidated = await invalidate(button.dataset.invalidatePath!);
	const visitorLeft = !button.isConnected;
	if (visitorLeft) return;

	if (invalidated) {
		window.location.reload();
		return;
	}

	button.disabled = false;
	if (status) status.textContent = 'The tag was not invalidated. Try again.';
});
