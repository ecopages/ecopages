import { eco, type HtmlTemplateProps } from '@ecopages/core';
import type { JSX } from '@solidjs/web';

export default eco.html<JSX.Element>({
	render: (props: HtmlTemplateProps<JSX.Element>) => (
		<html lang="en">
			<head>
				<meta charset="utf-8" />
				<title>{props.metadata.title}</title>
			</head>
			<body>{props.children}</body>
		</html>
	),
});
