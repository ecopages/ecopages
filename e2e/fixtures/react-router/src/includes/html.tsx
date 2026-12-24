import { eco } from '@ecopages/core';
import type { HtmlTemplateProps } from '@ecopages/core';
import type { ReactNode } from 'react';
import { Head } from '@/includes/head';

const HtmlTemplate = eco.component<HtmlTemplateProps, ReactNode>({
	dependencies: {
		components: [Head],
		scripts: [
			{
				src: '../lib/shared-chunk-probe.script.ts',
				attributes: { 'data-eco-rerun': 'true', 'data-eco-script-id': 'shared-chunk-probe' },
			},
		],
	},

	render: ({ children, metadata, headContent, language = 'en' }) => (
		<html lang={language}>
			<Head metadata={metadata}>{headContent}</Head>
			<body>{children}</body>
		</html>
	),
});

export default HtmlTemplate;
