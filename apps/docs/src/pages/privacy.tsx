import { eco } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';
import { docsBaseLayout } from '@ecopages/docs-kit/layouts';
import { TextPage } from '@/components/text-page';
import { docs, ECOPAGES_GITHUB } from '@/docs.config';
import { siteLayout } from '@/layouts/site-layout';

export default eco.page<{}, JsxRenderable>({
	layout: docsBaseLayout(docs, { slots: siteLayout.slots }),
	metadata: () => ({
		title: 'Privacy | Ecopages',
		description: 'What the Ecopages documentation site collects about its readers.',
		url: '/privacy',
	}),
	render: () => (
		<TextPage title="Privacy">
			<p>
				This page describes what ecopages.app, the Ecopages documentation site, collects about you. It has no
				accounts, forms or advertising.
			</p>
			<p>
				The site measures page views with a self-hosted Umami analytics instance, loaded from
				analytics.andeeplus.com. It records the address and title of the pages you visit, your referrer,
				browser, operating system, language, screen size and country. Umami does not set cookies and does not
				follow you across other sites. The analytics only runs on ecopages.app.
			</p>
			<p>
				Your colour-scheme choice and the search results you recently opened are saved in your browser's local
				storage and never sent to us. Search runs entirely in your browser against a file the site serves, so
				your queries are not transmitted. The site is delivered through Cloudflare, which processes request data
				such as your IP address to serve and protect the site under its own privacy policy.
			</p>
			<p>
				To ask about or request removal of data, open an issue at{' '}
				<a href={`${ECOPAGES_GITHUB}/issues`}>github.com/ecopages/ecopages/issues</a>. Issues are public, so
				leave personal details out of it.
			</p>
		</TextPage>
	),
});
