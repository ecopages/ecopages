export {};

/**
 * Binds the counters of the current document and unbinds them on `eco:before-swap`, so the evaluation that follows
 * a navigation binds the new document without a registry that outlives the module.
 */
function mountKitaCounters(): void {
	const roots = document.querySelectorAll<HTMLElement>('[data-kita-counter]');
	const abortController = new AbortController();

	for (const root of roots) {
		const value = root.querySelector<HTMLElement>('[data-kita-value]');
		const inc = root.querySelector<HTMLButtonElement>('[data-kita-inc]');
		if (!value || !inc) {
			continue;
		}

		inc.addEventListener(
			'click',
			() => {
				const next = Number(value.textContent ?? '0') + 1;
				value.textContent = String(next);
			},
			{ signal: abortController.signal },
		);
		root.dataset.kitaCounter = 'ready';
	}

	document.addEventListener(
		'eco:before-swap',
		() => {
			abortController.abort();
		},
		{ once: true, signal: abortController.signal },
	);
}

mountKitaCounters();
