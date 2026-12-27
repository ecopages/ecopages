/** @jsxImportSource @ecopages/jsx */
import { eco } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';

export const JsxBox = eco.component<{ children?: JsxRenderable }, JsxRenderable>({
	render: ({ children }) => <div data-testid="box">{children}</div>,
});
