/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import type { LayoutProps } from '@ecopages/core';
import { ThemeToggleReact } from '@/components/theme-toggle.react';
import {
	getPrimaryGroupId,
	getPrimaryLinkTestId,
	kitchenSinkShell,
	kitchenSinkShellTestId,
	mainContentId,
	primaryLinkGroups,
} from '@/data/primary-links';
import type { ReactNode } from 'react';
import type { RequestLayoutProps } from './request-layout-props';

/**
 * @remarks
 * `shell-nav.ts` marks the current link and may run before hydration, so the elements it writes to suppress the
 * mismatch.
 */
export const ReactPlaygroundLayout = eco.layout<ReactNode>({
	dependencies: {
		scripts: ['./base-layout/base-layout.script.ts'],
	},
	render: ({ children, requestInfo, viewerRole }: LayoutProps<ReactNode> & RequestLayoutProps) => {
		return (
			<div className="shell" data-testid={kitchenSinkShellTestId}>
				<a href={`#${mainContentId}`} className="shell-skip">
					Skip to content
				</a>
				<header className="shell-header">
					<p className="shell-name">{kitchenSinkShell.name}</p>
					<div className="shell-meta">
						{requestInfo ? (
							<span className="badge badge--mono shell-request">
								{requestInfo.requestId} {requestInfo.method} {requestInfo.pathname}
							</span>
						) : (
							<span className="badge">Static request context</span>
						)}
						<span className="badge">role: {viewerRole ?? 'viewer'}</span>
						<ThemeToggleReact />
					</div>
				</header>
				<div className="shell-body">
					<nav aria-label="Primary" className="shell-nav">
						<details className="shell-menu" suppressHydrationWarning>
							<summary>Menu</summary>
							<div className="shell-groups">
								{primaryLinkGroups.map((group) => {
									const labelId = group.label && getPrimaryGroupId(group.label);

									return (
										<div key={labelId ?? 'top'}>
											{group.label && (
												<p id={labelId} className="shell-label">
													{group.label}
												</p>
											)}
											<ul aria-labelledby={labelId}>
												{group.links.map((link) => (
													<li key={link.href}>
														<a
															href={link.href}
															data-testid={getPrimaryLinkTestId(link.href)}
															className="shell-link"
															suppressHydrationWarning
														>
															{link.label}
														</a>
													</li>
												))}
											</ul>
										</div>
									);
								})}
							</div>
						</details>
					</nav>
					<main id={mainContentId} tabIndex={-1} className="shell-main">
						{children}
					</main>
				</div>
				<footer className="shell-footer">
					<p>{kitchenSinkShell.footer}</p>
				</footer>
			</div>
		);
	},
});
