/** @jsxImportSource @solidjs/web */
import { eco } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { lazy, Loading } from 'solid-js';
import { Late } from '../components/late.solid.tsx';
import { contentSecurityPolicy } from '../lib/content-security-policy.ts';

const LatePanel = lazy(() => import('../components/late-panel.solid.tsx'));
const NestedPanel = lazy(() => import('../components/nested-panel.solid.tsx'));

/** A component of `lazy` in the shell, and one that only late content renders. */
export default eco.page<object, JSX.Element>({
	cache: 'dynamic',
	stream: true,
	middleware: [contentSecurityPolicy],
	metadata: () => ({ title: 'Lazy stream', description: 'Lazy stream' }),
	render: (props) => (
		<main>
			<Loading>
				<LatePanel name="shell-counter" />
			</Loading>
			<Late name="late" gate={props.query?.gate}>
				<NestedPanel name="late-counter" />
			</Late>
		</main>
	),
});
