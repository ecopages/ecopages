import { eco } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';
import { docsBaseLayout } from '@ecopages/docs-kit/layouts';
import { TextPage } from '@/components/text-page';
import { docs } from '@/docs.config';

/** A starting point: the first two paragraphs describe what the unmodified starter does; change them with the site. */
export default eco.page<{}, JsxRenderable>({
	layout: docsBaseLayout(docs),
	metadata: () => ({
		title: `Privacy | ${docs.site.title}`,
		description: `What ${docs.site.title} collects about its readers.`,
		url: '/privacy',
	}),
	render: () => (
		<TextPage title="Privacy">
			<p>
				This page describes what {docs.site.title} collects about you. The site has no accounts, forms or
				advertising, and the starter it was created from runs no analytics or tracking scripts.
			</p>
			<p>
				Your colour-scheme choice and the search results you recently opened are saved in your browser's local
				storage and never sent to the site. Search runs in your browser against a file the site serves, so your
				queries are not transmitted. Whoever hosts the site processes request data such as your IP address to
				deliver it, under their own privacy policy.
			</p>
			<p>
				If you add analytics, a comment system or any other third-party script, list it here, with what it
				records and where to ask about or remove that data.
			</p>
		</TextPage>
	),
});
