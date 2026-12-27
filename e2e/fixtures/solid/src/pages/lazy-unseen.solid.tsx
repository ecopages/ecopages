/** @jsxImportSource @solidjs/web */
import { eco } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { Loading } from 'solid-js';
import { ownLazy } from '../lib/own-lazy.ts';

const Panel = ownLazy(() => import('../components/late-panel.solid.tsx'));

/** A `lazy` the build does not see, since it does not come from `solid-js` here. */
export default eco.page<object, JSX.Element>({
	cache: 'dynamic',
	metadata: () => ({ title: 'Unseen', description: 'Unseen' }),
	render: () => (
		<main>
			<Loading fallback={<p>Loading</p>}>
				<Panel />
			</Loading>
		</main>
	),
});
