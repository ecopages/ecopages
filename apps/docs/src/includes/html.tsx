import { eco } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';
import { DocsHtml, docsColorSchemeBootScript } from '@ecopages/docs-kit/layouts';
import { docs } from '@/docs.config';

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
	render: (props) => <DocsHtml docs={docs} {...props} />,
});
