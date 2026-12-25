/** @jsxImportSource @ecopages/jsx */
import { eco } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';

export default eco.html<JsxRenderable>({
	render: ({ children, metadata, headContent, language = 'en' }) => (
		<html lang={language}>
			<head>
				<meta charset="UTF-8" />
				<title>{metadata.title}</title>
				{headContent}
			</head>
			<body>{children}</body>
		</html>
	),
});
