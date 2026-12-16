import { eco } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';
import { docsBaseLayout } from '@ecopages/docs-kit/layouts';
import { TextPage } from '@/components/text-page';
import { docs } from '@/docs.config';

/** A starting point: replace the channels with the ones you answer on, and set `site.organization.email` to match. */
export default eco.page<{}, JsxRenderable>({
	layout: docsBaseLayout(docs),
	metadata: () => ({
		title: `Contact | ${docs.site.title}`,
		description: `How to report a problem with ${docs.site.title} or get in touch.`,
		url: '/contact',
	}),
	render: () => (
		<TextPage title="Contact">
			<p>
				Tell readers where to reach you and what to expect. Replace the lines below with the channels you really
				answer on, and say how long a reply usually takes.
			</p>
			<ul class="flex list-disc flex-col gap-2 pl-6">
				<li>
					<strong>Bugs and feature requests:</strong> open an issue in your repository, with the version, the
					environment and the smallest example that shows the problem.
				</li>
				<li>
					<strong>Documentation errors:</strong> open an issue, or send a pull request against the page the
					reader is on.
				</li>
				<li>
					<strong>Security reports:</strong> give a private address, and ask reporters not to open a public
					issue for a vulnerability.
				</li>
				<li>
					<strong>Anything else:</strong> give an email address you read. Add it as{' '}
					<code>site.organization.email</code> in <code>docs.config.ts</code> too.
				</li>
			</ul>
		</TextPage>
	),
});
