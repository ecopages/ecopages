/** @jsxImportSource @ecopages/jsx */
import { eco } from '@ecopages/core';
import type { JsxCustomElementAttributes, JsxRenderable } from '@ecopages/jsx';

declare module '@ecopages/jsx' {
	interface JsxCustomIntrinsicElements {
		'tally-box': JsxCustomElementAttributes<HTMLElement>;
	}
}

export const Tally = eco.component<{ children?: JsxRenderable }, JsxRenderable>({
	dependencies: { scripts: [{ src: './tally.script.tsx', ssr: true }] },
	render: ({ children }) => <tally-box>{children}</tally-box>,
});
