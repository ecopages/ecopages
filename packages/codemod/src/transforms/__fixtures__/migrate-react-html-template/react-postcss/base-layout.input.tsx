import { eco, type LayoutProps, withBasePath } from '@ecopages/core';
import type { ReactNode } from 'react';
import { Logo } from '@/components/logo';
import { cx } from '@/lib/cx';
import { useThemeHotkey } from '@/lib/theme';
import './base-layout.css';

export interface BaseLayoutProps extends LayoutProps<ReactNode> {
	class?: string;
	id?: string;
	prose?: boolean;
}

function ThemeHotkey(): null {
	useThemeHotkey();
	return null;
}

export const BaseLayout = eco.layout<ReactNode, BaseLayoutProps>({
	dependencies: {
		scripts: ['./base-layout.script.ts'],
	},
	render: ({ children, class: className, prose = false }) => {
		return (
			<body>
				<ThemeHotkey />
				<header className="site-header">
					<Logo href={withBasePath('/')} title="Ecopages" />
				</header>
				<main className={cx('layout-main', prose && 'prose', className)}>{children}</main>
			</body>
		);
	},
});
