import Alpine from 'alpinejs';

/**
 * Registers the counter and starts Alpine, once per document.
 *
 * @remarks
 * Alpine watches the document, so it also starts the counters that a client navigation adds later.
 */
Alpine.data('counter', (count: number) => ({
	count,
	increment() {
		this.count += 1;
	},
}));

Alpine.start();
