import { eco } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';
import { docsBaseLayout } from '@ecopages/docs-kit/layouts';
import { TextPage } from '@/components/text-page';
import { docs } from '@/docs.config';
import { siteLayout } from '@/layouts/site-layout';

export default eco.page<{}, JsxRenderable>({
	layout: docsBaseLayout(docs, { slots: siteLayout.slots }),
	metadata: () => ({
		title: 'About Ecopages',
		description: 'What Ecopages is, who maintains it and where the source is.',
		url: '/about',
	}),
	render: () => (
		<TextPage title="About Ecopages">
			<p>
				Ecopages is an open-source web framework for building HTML-first multi-page applications in TypeScript.
				Pages are rendered to static HTML at build time by default, and interactive islands, request-time
				rendering and incremental static regeneration are opt-in. It ships integrations for Ecopages JSX, React,
				Solid, Lit, KitaJS and MDX.
			</p>
			<p>
				The project is created and maintained by Andrea Zanenghi and developed in the open in the Ecopages
				organization on GitHub, under the MIT licence. Releases are published to npm under the{' '}
				<code>@ecopages</code> scope, and every change lands through a public pull request.
			</p>
			<p>
				This site, ecopages.app, is the project's documentation. It is built with Ecopages and its docs kit, and
				every docs page is also available as Markdown through{' '}
				<a href={docs.urls.href(docs.urls.llmsTxt())}>/llms.txt</a>. Ecopages is an open-source project: nothing
				on this site is for sale.
			</p>
		</TextPage>
	),
});
