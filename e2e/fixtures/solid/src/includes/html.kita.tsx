import { eco, type HtmlTemplateProps } from '@ecopages/core';

export default eco.html({
	dependencies: { scripts: ['./router.ts'] },
	render: ({ children, metadata, headContent }: HtmlTemplateProps) => (
		<html lang="en">
			<head>
				<meta charset="utf-8" />
				<title safe>{metadata.title}</title>
				{headContent as 'safe'}
			</head>
			<body>{children as 'safe'}</body>
		</html>
	),
});
