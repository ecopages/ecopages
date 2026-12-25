/** @jsxImportSource @ecopages/jsx */
import { eco } from '@ecopages/core';
import { JsxLayout } from '../layouts/jsx-layout.eco';

export default eco.page({
	layout: JsxLayout,
	metadata: () => ({ title: 'JSX static', description: 'JSX static' }),
	dependencies: {
		scripts: [
			{ src: './radiant-production-probe.script.tsx', ssr: true },
			{ src: '@ecopages/e2e-package-scripts/probe', ssr: true },
		],
	},
	render: () => (
		<>
			<h1>jsx-static</h1>
			<radiant-production-probe />
			<package-probe />
		</>
	),
});
