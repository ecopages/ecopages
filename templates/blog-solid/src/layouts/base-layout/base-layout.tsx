import { eco, type LayoutProps, withBasePath } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { ThemeToggle } from '@/components/theme-toggle';
import './base-layout.css';

export const BaseLayout = eco.layout<JSX.Element, LayoutProps<JSX.Element>>({
	dependencies: {
		scripts: ['./router.script.ts'],
	},
	render: (props) => (
		<div class="layout-container">
			<header class="site-header">
				<div class="header-content">
					<a href={withBasePath('/')} class="logo">
						EcoBlog
					</a>
					<div class="header-actions">
						<a href={withBasePath('/about/')} class="nav-link">
							About
						</a>
						<a href={withBasePath('/rss.xml')} class="nav-link">
							RSS
						</a>
						<ThemeToggle />
					</div>
				</div>
			</header>
			<main class="main-content">{props.children}</main>
			<footer class="site-footer">
				<p>EcoBlog. Built with Ecopages.</p>
				<a
					href="https://github.com/ecopages/ecopages"
					target="_blank"
					rel="noopener noreferrer"
					class="footer-link"
				>
					GitHub
				</a>
			</footer>
		</div>
	),
});
