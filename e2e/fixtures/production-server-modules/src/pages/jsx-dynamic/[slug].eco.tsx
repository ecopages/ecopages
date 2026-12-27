/** @jsxImportSource @ecopages/jsx */
import { eco } from '@ecopages/core';
import { JsxLayout } from '../../layouts/jsx-layout.eco';

const layout = JsxLayout;

export default eco.page({
	layout,
	cache: 'dynamic',
	metadata: () => ({ title: 'JSX dynamic', description: 'JSX dynamic' }),
	dependencies: {
		scripts: [
			{ src: '@ecopages/e2e-package-scripts/probe', ssr: true },
			{ src: '@ecopages/e2e-package-scripts/dynamic-probe', ssr: true },
		],
	},
	render: ({ params }) => (
		<>
			<h1>jsx-dynamic {String(params?.slug)}</h1>
			{params?.slug === 'plain' ? null : (
				<>
					<package-probe />
					<dynamic-probe />
				</>
			)}
		</>
	),
});
