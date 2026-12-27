/** @jsxImportSource @solidjs/web */
import { eco } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { lazy, Loading } from 'solid-js';

const EagerPanel = lazy(() => import('./late-panel.solid.tsx'));
const WaitingPanel = lazy(() => import('./nested-panel.solid.tsx'));

export const EagerLazyIsland = eco.component<object, JSX.Element>({
	island: true,
	render: () => (
		<Loading>
			<EagerPanel name="eager-island-counter" />
		</Loading>
	),
});

export const WaitingLazyIsland = eco.component<object, JSX.Element>({
	island: { 'on:interaction': 'mouseenter' },
	render: () => (
		<Loading>
			<WaitingPanel name="waiting-island-counter" />
		</Loading>
	),
});
