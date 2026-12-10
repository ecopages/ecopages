import { eco } from '@ecopages/core';
import { DOCS_COLOR_SCHEME_BOOT_SCRIPT } from '@ecopages/docs-kit/layouts';
import { Head } from '@/includes/head';
import type { JsxRenderable } from '@ecopages/jsx';

const HtmlTemplate = eco.html<JsxRenderable>({
	dependencies: {
		stylesheets: ['../styles/tailwind.css'],
		scripts: [{ content: DOCS_COLOR_SCHEME_BOOT_SCRIPT }],
	},

	render: ({ children, metadata, headContent, language = 'en' }) => {
		return (
			<html lang={language}>
				<Head metadata={metadata}>{headContent}</Head>
				{children as 'safe'}
			</html>
		);
	},
});

export default HtmlTemplate;
