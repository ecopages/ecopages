import { eco, withBasePath } from '@ecopages/core';

export const BaseLayout = eco.layout({
	dependencies: {
		stylesheets: ['./base-layout.css'],
		scripts: ['./base-layout.script.ts', '@ecopages/e2e-package-scripts/mark'],
	},
	render: ({ children }) => (
		<main data-testid="base-layout">
			<nav>
				<a href={withBasePath('/')} data-testid="link-home">
					Home
				</a>
				<a href={withBasePath('/about')} data-testid="link-about">
					About
				</a>
				<a href="/" data-testid="link-outside">
					Origin root
				</a>
			</nav>
			{children as 'safe'}
		</main>
	),
});
