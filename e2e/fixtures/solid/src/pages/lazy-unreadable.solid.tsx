/** @jsxImportSource @solidjs/web */
import { eco } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { lazy } from 'solid-js';

const Panel = lazy(() => import('../components/late-panel.solid.tsx').then((panel) => panel));

export default eco.page<object, JSX.Element>({
	cache: 'dynamic',
	metadata: () => ({ title: 'Unreadable', description: 'Unreadable' }),
	render: () => <Panel />,
});
