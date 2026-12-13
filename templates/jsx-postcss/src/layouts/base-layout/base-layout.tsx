import { eco, type LayoutProps, withBasePath } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';
import { Logo } from '@/components/logo/logo';
import { ThemeToggle } from '@/components/theme-toggle';
import { cx } from '@/lib/cx';
import './base-layout.css';

export interface BaseLayoutProps extends LayoutProps<JsxRenderable> {
	class?: string;
	prose?: boolean;
}

export const BaseLayout = eco.layout<JsxRenderable, BaseLayoutProps>({
	dependencies: {
		scripts: [{ src: './base-layout.script.ts', attributes: { 'data-eco-rerun': '' } }],
	},
	render: ({ children, class: className, prose = false }) => {
		return (
			<body>
				<header class="site-header">
					<Logo href={withBasePath('/')} title="Ecopages" />
					<ThemeToggle />
				</header>
				<main class={cx('layout-main', prose && 'prose', className)}>{children}</main>
			</body>
		);
	},
});
