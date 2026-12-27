/** @jsxImportSource @solidjs/web */
import { eco } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { Report } from '../components/report.solid.tsx';
import { MainLayout } from '../layouts/main.layout.solid.tsx';

export default eco.page<object, JSX.Element>({
	cache: 'dynamic',
	stream: false,
	layout: MainLayout,
	metadata: () => ({ title: 'finished', description: 'finished' }),
	render: (props) => <Report query={props.query} />,
});
