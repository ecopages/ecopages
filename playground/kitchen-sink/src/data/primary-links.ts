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
	name: 'Kitchen sink',
	footer: 'Ecopages kitchen sink playground',
} as const;

export const mainContentId = 'main-content';

export type PrimaryLinkGroup = {
	/** Absent for the links that stand alone at the top of the menu. */
	label?: string;
	links: PrimaryLink[];
};

export const primaryLinkGroups: PrimaryLinkGroup[] = [
	{ links: [{ href: '/', label: 'Overview' }] },
	{
		label: 'Rendering',
		links: [
			{ href: '/integration-matrix/', label: 'Matrix' },
			...integrationMatrixEntryRoutes.map((route) => ({ href: toPagePath(route.href), label: route.label })),
			{ href: '/react-lab/', label: 'React page' },
			{ href: '/react-script-app/', label: 'React script' },
			{ href: '/solid-lab/', label: 'Solid page' },
			{ href: '/solid-island/', label: 'Solid islands' },
			{ href: '/alpine/', label: 'Alpine' },
		],
	},
	{
		label: 'Streaming',
		links: [
			{ href: '/streaming/', label: 'Overview' },
			{ href: '/streaming/ecopages-jsx/', label: 'Ecopages JSX' },
			{ href: '/streaming/kita/', label: 'Kita' },
			{ href: '/streaming/react/', label: 'React' },
			{ href: '/streaming/solid/', label: 'Solid' },
			{ href: '/streaming/mixed/', label: 'Mixed' },
		],
	},
	{
		label: 'Routing',
		links: [
			{ href: '/catalog/semantic-html/', label: 'Catalog' },
			{ href: '/explicit/team', label: 'Explicit' },
			{ href: '/latest', label: 'ctx.render()' },
			{ href: '/nested-layouts/reading/', label: 'Nested Layouts' },
			{ href: '/persisted-video/', label: 'Persisted video' },
		],
	},
	{
		label: 'Server',
		links: [
			{ href: '/patterns/middleware/', label: 'Middleware' },
			{ href: '/patterns/locals/', label: 'Locals in React' },
			{ href: '/patterns/guards/', label: 'Guards' },
			{ href: '/patterns/page-cache/', label: 'Page cache' },
			{ href: '/api-lab/', label: 'API lab' },
			{ href: '/ws-chat/', label: 'WS chat' },
			{ href: '/react-server-files/', label: 'File tree' },
			{ href: '/react-server-metadata/', label: 'Metadata' },
		],
	},
	{
		label: 'Content',
		links: [
			{ href: '/docs/', label: 'MDX' },
			{ href: '/react-content/', label: 'React MDX' },
			{ href: '/posts/first-post/', label: 'Post' },
		],
	},
	{
		label: 'Styles and assets',
		links: [
			{ href: '/images/', label: 'Images' },
			{ href: '/transitions/', label: 'Transitions' },
			{ href: '/postcss/', label: 'Tailwind CSS' },
		],
	},
];

export const primaryLinks: PrimaryLink[] = primaryLinkGroups.flatMap((group) => group.links);

export const getPrimaryGroupId = (label: string): string => `nav-${label.toLowerCase().replace(/\s+/g, '-')}`;
