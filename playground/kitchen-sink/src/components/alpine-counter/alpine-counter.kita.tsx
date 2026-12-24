import { eco } from '@ecopages/core';
import '../integration-counter.css';

/** A counter whose behaviour is Alpine directives in server-rendered markup. */
export const AlpineCounter = eco.component({
	dependencies: {
		scripts: [{ src: './alpine-counter.script.ts', lazy: { 'on:visible': true } }],
	},
	render: ({ count = 0 }: { count?: number }) => (
		<div
			class="integration-counter"
			data-alpine-counter
			data-testid="alpine-counter"
			x-data={`counter(${count})`}
			x-init="$el.dataset.ready = 'true'"
		>
			<button class="integration-counter__button" type="button" aria-label="Increment" x-on:click="increment">
				+
			</button>
			<span class="integration-counter__value" x-text="count">
				{count}
			</span>
		</div>
	),
});
