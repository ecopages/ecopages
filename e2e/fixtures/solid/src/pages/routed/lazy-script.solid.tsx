/** @jsxImportSource @solidjs/web */
import { eco } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { LazyScript } from '../../components/lazy-script.solid.tsx';
import { Outer } from '../../layouts/routed.layout.solid.tsx';

export default eco.page<object, JSX.Element>({
	dependencies: { components: [LazyScript] },
	layout: [{ component: Outer, props: () => ({ title: 'Lazy script' }) }],
	metadata: () => ({ title: 'Lazy script', description: 'Lazy script' }),
	render: () => <LazyScript />,
});
