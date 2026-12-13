import { eco } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';
import { getComponent, getEntryDependencies } from 'ecopages:content/dev/server';
import { DEV_INDEX_SLUG, DEV_ROBOTS, devEntryHref } from '@/content/dev';
import { DevSources } from '@/components/dev-page';
import { devCrumbs, devEntries } from '@/lib/dev-nav';
import { DevLayout } from '@/layouts/dev-layout';

const overview = devEntries.find((entry) => entry.slug === DEV_INDEX_SLUG)!;

export default eco.page<{}, JsxRenderable>({
	layout: { component: DevLayout, props: () => ({ currentPath: devEntryHref(DEV_INDEX_SLUG) }) },
	metadata: () => ({
		title: `Developers | ${overview.title}`,
		description: overview.description,
		url: devEntryHref(DEV_INDEX_SLUG),
		robots: DEV_ROBOTS,
		breadcrumbs: devCrumbs(devEntryHref(DEV_INDEX_SLUG)),
	}),
	dependencies: () => getEntryDependencies(DEV_INDEX_SLUG),
	render: async () => {
		const Content = await getComponent(DEV_INDEX_SLUG);

		return (
			<>
				{await Content({})}
				<DevSources sources={overview.sources} />
			</>
		);
	},
});
