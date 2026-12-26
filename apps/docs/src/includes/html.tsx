import { eco } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';
import { DocsHtml, docsColorSchemeBootScript } from '@ecopages/docs-kit/layouts';
import { docs } from '@/docs.config';

/**
 * The Umami analytics tag of ecopages.app.
 *
 * @remarks
 * A plain external script in the head, outside the Html's `dependencies`, so the build neither bundles nor rewrites
 * it. The browser router keeps a head script whose `src` is already in the document, so it loads once per visit.
 * `data-domains` limits counting to the production domain, so local runs and preview deployments send nothing.
 */
/** `async`, since the scripts of the site come after it: a deferred one holds them up until its host answers. */
const ANALYTICS = (
	<script
		async
		src="https://analytics.andeeplus.com/script.js"
		data-website-id="3ba45ea2-4821-4572-a091-93bc0db091c3"
		data-domains="ecopages.app"
	></script>
);

export default eco.html<JsxRenderable>({
	dependencies: {
		stylesheets: ['../styles/tailwind.css'],
		scripts: [
			{ content: docsColorSchemeBootScript(docs) },
			{ src: '@ecopages/docs-kit/elements', ssr: true },
			{ src: '@ecopages/radiant-ui/chip', ssr: true },
			'@ecopages/docs-kit/client',
		],
	},
	render: (props) => (
		<DocsHtml
			docs={docs}
			{...props}
			headContent={
				<>
					{ANALYTICS}
					{props.headContent}
				</>
			}
		/>
	),
});
