/** @jsxImportSource @solidjs/web */
import { eco } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { Report } from '../components/report.solid.tsx';
import { MainLayout } from '../layouts/main.layout.solid.tsx';
import { contentSecurityPolicy } from '../lib/content-security-policy.ts';

export default eco.page<object, JSX.Element>({
	cache: 'dynamic',
	stream: true,
	middleware: [contentSecurityPolicy],
	layout: MainLayout,
	metadata: () => ({ title: 'nonce', description: 'nonce' }),
	render: (props) => <Report query={props.query} />,
});
