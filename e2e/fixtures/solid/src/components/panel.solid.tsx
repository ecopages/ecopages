/** @jsxImportSource @solidjs/web */
import { eco } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { Counter } from './counter.solid.tsx';

/** An island that imports a module another island of the Page has its Component in. */
export const PanelIsland = eco.component<object, JSX.Element>({
	render: () => (
		<aside>
			<Counter name="panel" />
		</aside>
	),
});
