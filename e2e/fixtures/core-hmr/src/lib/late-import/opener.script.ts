const button = document.querySelector<HTMLButtonElement>('[data-testid="late-import"]');
button?.addEventListener('click', async () => {
	const { label } = await import('./panel.ts');
	button.textContent = label;
});
if (button) button.dataset.ready = 'true';
