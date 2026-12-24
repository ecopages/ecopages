/** Copies the error, and selects its stack instead when the browser refuses the clipboard. */
async function copyError(button: HTMLElement): Promise<void> {
	try {
		await navigator.clipboard.writeText(button.dataset.copyError ?? '');
		button.textContent = 'Copied';
	} catch {
		const stack = document.querySelector('.error500__stack');
		if (stack) window.getSelection()?.selectAllChildren(stack);
		button.textContent = stack ? 'Not copied, stack selected' : 'Could not copy';
	}
}

document.addEventListener('click', (event) => {
	const button = event.target instanceof Element && event.target.closest<HTMLElement>('[data-copy-error]');
	if (button) void copyError(button);
});
