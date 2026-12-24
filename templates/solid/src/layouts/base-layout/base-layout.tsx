import { eco, type LayoutProps, withBasePath } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { onSettled } from 'solid-js';
import { Logo } from '@/components/logo';
import { cx } from '@/lib/cx';
import { startThemeHotkey } from '@/lib/theme';
import './base-layout.css';

export interface BaseLayoutProps extends LayoutProps<JSX.Element> {
	class?: string;
	prose?: boolean;
}

export const BaseLayout = eco.layout<JSX.Element, BaseLayoutProps>({
	dependencies: {
		scripts: ['./router.script.ts'],
	},
	render: (props) => {
		onSettled(startThemeHotkey);
		return (
			<>
				<header class="site-header">
					<Logo href={withBasePath('/')} title="Ecopages" />
				</header>
				<main class={cx('layout-main', props.prose && 'prose', props.class)}>{props.children}</main>
			</>
		);
	},
});
