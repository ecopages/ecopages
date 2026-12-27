import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import '../styles.css';

export default eco.html<ReactNode>({
	render: ({ children, metadata, headContent, language = 'en' }) => (
		<html lang={language}>
			<head>
				<meta charSet="UTF-8" />
				<meta name="viewport" content="width=device-width, initial-scale=1" />
				<title>{metadata.title}</title>
				{headContent}
			</head>
			<body>{children}</body>
		</html>
	),
});
