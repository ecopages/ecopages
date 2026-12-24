import { eco } from '@ecopages/core';
import type { HtmlTemplateProps } from '@ecopages/core';
import type { ReactNode } from 'react';
import { Head } from '@/includes/head';

const HtmlTemplate = eco.component<HtmlTemplateProps, ReactNode>({
	dependencies: {
		stylesheets: ['../styles/tailwind.css'],
	},

	render: ({ children, metadata, headContent, language = 'en' }) => {
		return (
			<html lang={language as string}>
				<Head metadata={metadata}>{headContent}</Head>
				<body>{children as ReactNode}</body>
			</html>
		);
	},
});

export default HtmlTemplate;
