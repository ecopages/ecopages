import type { HtmlTemplateProps } from '@ecopages/core';
import { eco } from '@ecopages/core';

export default eco.html({
	render: ({ children, metadata }: HtmlTemplateProps) => (
		<html lang="en">
			<head>
				<meta charset="UTF-8" />
				<title>{metadata.title}</title>
			</head>
			<body>{children as 'safe'}</body>
		</html>
	),
});
