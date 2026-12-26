document.addEventListener('click', (event) => {
	if (!(event.target instanceof Element) || !event.target.closest('[data-testid="opener"]')) return;
	document.documentElement.dataset.opener = 'opened';
});
