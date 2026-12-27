/** @jsxImportSource @ecopages/jsx */
import { eco } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';

export const JsxCounter = eco.component<{ name: string }, JsxRenderable>({
	dependencies: { scripts: [{ src: './jsx-counter.script.ts', ssr: true }] },
	render: ({ name }) => (
		<jsx-counter>
			<button type="button" data-ref="button" data-testid={name}>
				{`${name}: 0`}
			</button>
		</jsx-counter>
	),
});
