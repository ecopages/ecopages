/** @jsxImportSource @solidjs/web */
import { eco } from '@ecopages/core';
import type { JSX } from '@solidjs/web';

export const LazyScript = eco.component<object, JSX.Element>({
	dependencies: { scripts: [{ src: './lazy-script.script.ts', lazy: { 'on:interaction': 'click' } }] },
	render: () => (
		<button type="button" data-testid="lazy-script">
			Load the script
		</button>
	),
});
