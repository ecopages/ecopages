import { eco, type LayoutProps, withBasePath } from '@ecopages/core';
import type { ReactNode } from 'react';
import { Logo } from '@/components/logo';
import { ThemeToggle } from '@/components/theme-toggle';
import { cx } from '@/lib/cx';
import './base-layout.css';

export interface BaseLayoutProps extends LayoutProps<ReactNode> {
	class?: string;
	id?: string;
	prose?: boolean;
}

export const BaseLayout = eco.layout<ReactNode, BaseLayoutProps>({
	render: ({ children, class: className, prose = false }) => {
		return (
			<>
				<header className="site-header">
					<Logo href={withBasePath('/')} title="Ecopages" />
					<ThemeToggle />
				</header>
				<main className={cx('layout-main', prose && 'prose', className)}>{children}</main>
			</>
		);
	},
});
