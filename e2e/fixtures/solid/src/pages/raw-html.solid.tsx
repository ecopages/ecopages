/** @jsxImportSource @solidjs/web */
import { eco } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { RawHtml } from '../components/raw-html.solid.tsx';
import { MainLayout } from '../layouts/main.layout.solid.tsx';

export default eco.page<object, JSX.Element>({
	cache: 'dynamic',
	stream: true,
	layout: MainLayout,
	metadata: () => ({ title: 'raw html', description: 'raw html' }),
	render: () => <RawHtml />,
});
