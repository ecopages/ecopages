import { eco } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';
import { docsBaseLayout } from '@ecopages/docs-kit/layouts';
import { TextPage } from '@/components/text-page';
import { docs, ECOPAGES_GITHUB } from '@/docs.config';
import { siteLayout } from '@/layouts/site-layout';

const EMAIL = 'andrea.zanenghi@gmail.com';

export default eco.page<{}, JsxRenderable>({
	layout: docsBaseLayout(docs, { slots: siteLayout.slots }),
	metadata: () => ({
		title: 'Contact | Ecopages',
		description: 'How to report a bug, fix the docs or reach the Ecopages maintainer.',
		url: '/contact',
	}),
	render: () => (
		<TextPage title="Contact">
			<p>
				Ecopages has no support desk. The fastest way to reach the maintainer is GitHub, where the work happens
				in public.
			</p>
			<ul class="flex list-disc flex-col gap-2 pl-6">
				<li>
					<strong>Bugs and feature requests:</strong> open an issue at{' '}
					<a href={`${ECOPAGES_GITHUB}/issues`}>github.com/ecopages/ecopages/issues</a>. Search first, and
					include the Ecopages version, your runtime and the smallest example that shows the problem.
				</li>
				<li>
					<strong>Documentation errors:</strong> open an issue, or send a pull request against the page you
					are reading.
				</li>
				<li>
					<strong>Security reports:</strong> do not open a public issue. Email{' '}
					<a href={`mailto:${EMAIL}`}>{EMAIL}</a> with the affected version and the steps to reproduce, and
					you will get a reply and a disclosure date.
				</li>
				<li>
					<strong>Anything else:</strong> email <a href={`mailto:${EMAIL}`}>{EMAIL}</a>. This is a small
					open-source project, so replies can take a few days.
				</li>
			</ul>
		</TextPage>
	),
});
