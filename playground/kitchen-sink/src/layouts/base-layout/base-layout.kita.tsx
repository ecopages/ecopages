import { eco } from '@ecopages/core';
import type { LayoutProps } from '@ecopages/core';
import { ThemeToggle } from '../../components/theme-toggle.kita';
import { requestLayoutProps, type RequestLayoutProps } from '../request-layout-props';
import {
	getPrimaryGroupId,
	getPrimaryLinkTestId,
	kitchenSinkShell,
	kitchenSinkShellTestId,
	mainContentId,
	primaryLinkGroups,
} from '@/data/primary-links';

/**
 * @remarks
 * `any` because Pages of several Integrations use this Layout, each with its own element type, and `eco.layout()`
 * accepts only `children` of the type the Layout renders. Core turns them into HTML before Kita renders them.
 */
type BaseLayoutProps = LayoutProps<any> & RequestLayoutProps;

export const BaseLayout = eco.layout<string, BaseLayoutProps>({
	dependencies: {
		scripts: ['./base-layout.script.ts'],
	},
	render: ({ children, requestInfo, viewerRole }: BaseLayoutProps) => {
		return (
			<div class="shell" data-testid={kitchenSinkShellTestId}>
				<a href={`#${mainContentId}`} class="shell-skip">
					Skip to content
				</a>
				<header class="shell-header">
					<p class="shell-name">{kitchenSinkShell.name}</p>
					<div class="shell-meta">
						{requestInfo ? (
							<span class="badge badge--mono shell-request">
								{requestInfo.requestId} {requestInfo.method} {requestInfo.pathname}
							</span>
						) : (
							<span class="badge">Static request context</span>
						)}
						<span class="badge">role: {viewerRole ?? 'viewer'}</span>
						<ThemeToggle />
					</div>
				</header>
				<div class="shell-body">
					<nav aria-label="Primary" class="shell-nav">
						<details class="shell-menu">
							<summary>Menu</summary>
							<div class="shell-groups">
								{primaryLinkGroups.map((group) => {
									const labelId = group.label && getPrimaryGroupId(group.label);

									return (
										<div>
											{group.label && (
												<p id={labelId} class="shell-label">
													{group.label}
												</p>
											)}
											<ul aria-labelledby={labelId}>
												{group.links.map((link) => (
													<li>
														<a
															href={link.href}
															data-testid={getPrimaryLinkTestId(link.href)}
															class="shell-link"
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
					<main id={mainContentId} tabindex="-1" class="shell-main">
						{children}
					</main>
				</div>
				<footer class="shell-footer">
					<p>{kitchenSinkShell.footer}</p>
				</footer>
			</div>
		);
	},
});

/** Layout entry for dynamic pages that run `requestInfoMiddleware`. */
export const requestInfoBaseLayout = {
	component: BaseLayout,
	props: requestLayoutProps,
};
