import { toPagePath } from '@ecopages/core';
import { integrationMatrixEntryRoutes } from './integration-matrix';

export type PrimaryLink = {
	href: string;
	label: string;
};

export function getPrimaryLinkTestId(href: string): string {
	const normalized = href
		.replace(/^\/|\/+$/g, '')
		.replace(/\//g, '-')
		.replace(/[^a-zA-Z0-9-]/g, '-');
	return `primary-link-${normalized || 'home'}`;
}

export function getRouteLinkTestId(href: string): string {
	const normalized = href
		.replace(/^\/|\/+$/g, '')
		.replace(/\//g, '-')
		.replace(/[^a-zA-Z0-9-]/g, '-');
	return `route-link-${normalized || 'home'}`;
}

export function getPageTestId(href: string): string {
	const normalized = href
		.replace(/^\/|\/+$/g, '')
		.replace(/\//g, '-')
		.replace(/[^a-zA-Z0-9-]/g, '-');
	return `page-${normalized || 'home'}`;
}

export const kitchenSinkShellTestId = 'kitchen-sink-shell';

export const kitchenSinkShell = {
	eyebrow: 'Kitchen sink',
	title: 'Render layers, routes, middleware, and APIs in one app',
	footerLead: 'File-system pages and explicit handlers share the same shell, layout, and dependency pipeline.',
	footerTrail: 'Send the x-kitchen-role: admin header to unlock the admin group endpoints.',
} as const;

export const primaryLinks: PrimaryLink[] = [
	{ href: '/', label: 'Overview' },
	{ href: toPagePath('/integration-matrix'), label: 'Matrix' },
	...integrationMatrixEntryRoutes.map((route) => ({ href: toPagePath(route.href), label: route.label })),
	{ href: toPagePath('/images'), label: 'Images' },
	{ href: toPagePath('/transitions'), label: 'Transitions' },
	{ href: toPagePath('/patterns/middleware'), label: 'Middleware' },
	{ href: toPagePath('/catalog/semantic-html'), label: 'Catalog route' },
	{ href: '/explicit/team', label: 'Explicit route' },
	{ href: '/latest', label: 'ctx.render()' },
	{ href: toPagePath('/api-lab'), label: 'API lab' },
	{ href: toPagePath('/docs'), label: 'MDX' },
	{ href: toPagePath('/react-content'), label: 'React MDX' },
	{ href: toPagePath('/posts/first-post'), label: 'Content Post' },
	{ href: toPagePath('/react-lab'), label: 'React page' },
	{ href: toPagePath('/react-script-app'), label: 'React script' },
	{ href: toPagePath('/react-server-files'), label: 'Server tree' },
	{ href: toPagePath('/react-server-metadata'), label: 'Server metadata' },
	{ href: toPagePath('/postcss'), label: 'PostCSS test' },
	{ href: toPagePath('/ws-chat'), label: 'WS Chat' },
];
