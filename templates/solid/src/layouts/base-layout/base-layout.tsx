import { eco, type LayoutProps, withBasePath } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { Logo } from '@/components/logo';
import { ThemeToggle } from '@/components/theme-toggle';
import './base-layout.css';

export interface BaseLayoutProps extends LayoutProps<JSX.Element> {
	class?: string;
	prose?: boolean;
}

export const BaseLayout = eco.layout<JSX.Element, BaseLayoutProps>({
	dependencies: {
		scripts: ['./router.script.ts'],
	},
	render: (props) => (
		<>
			<header class="site-header">
				<Logo href={withBasePath('/')} title="Ecopages" />
				<ThemeToggle />
			</header>
			<main class={['layout-main', { prose: props.prose }, props.class]}>{props.children}</main>
		</>
	),
});
