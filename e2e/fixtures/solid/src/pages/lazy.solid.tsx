/** @jsxImportSource @solidjs/web */
import { eco } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { createSignal, lazy, Loading, Show } from 'solid-js';

const LatePanel = lazy(() => import('../components/late-panel.solid.tsx'));
const NamedPanel = lazy(() => import('../components/named-panel.solid.tsx'), { export: 'NamedPanel' });

/** Shows a component of `lazy` on a click, or two in the first render with `?first`. */
function Opener(props: { first: boolean }) {
	const [open, setOpen] = createSignal(props.first);
	return (
		<main>
			<button type="button" data-testid="open" onClick={() => setOpen(true)}>
				Open
			</button>
			<a href="/lazy-islands/" data-testid="to-lazy-islands">
				Islands
			</a>
			<Show when={open()}>
				<Loading fallback={<p>Loading panel</p>}>
					<LatePanel />
				</Loading>
			</Show>
			<Show when={props.first}>
				<NamedPanel />
			</Show>
		</main>
	);
}

export default eco.page<{ first: boolean }, JSX.Element>({
	cache: 'dynamic',
	metadata: () => ({ title: 'Lazy', description: 'Lazy' }),
	props: async ({ query }) => ({ first: query?.first !== undefined }),
	render: (props) => <Opener first={props.first} />,
});
