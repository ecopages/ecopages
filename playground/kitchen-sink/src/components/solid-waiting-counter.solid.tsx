/** @jsxImportSource @solidjs/web */
import { eco } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { SolidCounter } from './solid-counter.solid';

/** Loads its code when a pointer or the focus reaches it. */
export const SolidWaitingCounter = eco.component<object, JSX.Element>({
	island: { 'on:interaction': 'mouseenter,focusin' },
	render: () => (
		<div data-testid="solid-waiting">
			<SolidCounter />
		</div>
	),
});
