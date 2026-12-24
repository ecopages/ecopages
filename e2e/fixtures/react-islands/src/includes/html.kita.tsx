import { eco, type HtmlTemplateProps } from '@ecopages/core';

export default eco.html({
	dependencies: { scripts: [{ content: 'window.htmlScriptRuns = (window.htmlScriptRuns ?? 0) + 1;' }] },
	render: ({ children, metadata, headContent }: HtmlTemplateProps) => (
		<html lang="en">
			<head>
				<meta charset="utf-8" />
				<title safe>{metadata.title}</title>
				<link rel="icon" href="data:," />
				{headContent as 'safe'}
			</head>
			<body>{children as 'safe'}</body>
		</html>
	),
});
