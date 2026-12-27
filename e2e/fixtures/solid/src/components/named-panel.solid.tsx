/** @jsxImportSource @solidjs/web */
import { lazy } from 'solid-js';
import { Counter } from './counter.solid.tsx';

const NestedPanel = lazy(() => import('./nested-panel.solid.tsx'));

/** A named export for `lazy`, with a `lazy` component of its own. */
export function NamedPanel() {
	return (
		<section>
			<Counter name="named-counter" />
			<NestedPanel />
		</section>
	);
}
