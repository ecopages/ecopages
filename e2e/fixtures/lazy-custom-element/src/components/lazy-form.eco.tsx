/** @jsxImportSource @ecopages/jsx */
import { eco } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';

function FormRenderer({ label }: { label: string }): JsxRenderable {
	return (
		<form-host class="lazy-form">
			<button type="submit">{label}</button>
		</form-host>
	);
}

/** A Component whose root is the custom element a nested component returns, with an `on:idle` script. */
export const LazyForm = eco.component<{}, JsxRenderable>({
	dependencies: {
		scripts: [
			{ src: './form-host.script.ts', ssr: true },
			{ src: './lazy-form.idle.script.ts', lazy: { 'on:idle': true } },
		],
	},
	render: () => <FormRenderer label="Send" />,
});
