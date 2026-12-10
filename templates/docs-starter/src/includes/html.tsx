import { eco } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';
import { DOCS_COLOR_SCHEME_BOOT_SCRIPT, DocsHtml } from '@ecopages/docs-kit/layouts';
import { docs } from '@/docs.config';
import '../styles/tailwind.css';

export default eco.html<JsxRenderable>({
	dependencies: {
		scripts: [
			{ content: DOCS_COLOR_SCHEME_BOOT_SCRIPT },
			{ src: './docs-elements.script.ts', ssr: true },
			'./docs.script.ts',
		],
	},
	render: (props) => <DocsHtml docs={docs} {...props} />,
});
