import { eco } from '@ecopages/core';
import type { HtmlTemplateProps } from '@ecopages/core';
import type { ReactNode } from 'react';
import { Head } from '@/includes/head';
import { EcoPropsScript } from '@ecopages/react-router';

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

	render: ({ children, metadata, headContent, language = 'en', pageProps, pageModuleUrl }) => (
		<html lang={language}>
			<Head metadata={metadata}>
				{headContent}
				<EcoPropsScript data={pageProps} moduleUrl={pageModuleUrl} />
			</Head>
			<body>{children}</body>
		</html>
	),
});

export default HtmlTemplate;
