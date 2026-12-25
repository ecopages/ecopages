import { eco, type HtmlTemplateProps } from '@ecopages/core';
import type { ReactNode } from 'react';

export default eco.html({
	render: ({ children, metadata, headContent, language = 'en' }: HtmlTemplateProps<ReactNode>) => (
		<html lang={language}>
			<head>
				<meta charSet="UTF-8" />
				<title>{metadata.title}</title>
				{headContent}
			</head>
			<body>{children}</body>
		</html>
	),
});
