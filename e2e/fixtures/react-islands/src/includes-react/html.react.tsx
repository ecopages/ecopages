/** @jsxImportSource react */
import { eco, type HtmlTemplateProps } from '@ecopages/core';
import type { ReactNode } from 'react';
import { Banner } from '../components/banner.kita.tsx';
import { LoadIsland } from '../components/declared-islands.react.tsx';
import { InteractionIsland } from '../components/interaction-island.react.tsx';

/** An Html template in React with islands and a Kita Component of its own, which no Page hydrates. */
export default eco.html<ReactNode>({
	dependencies: { components: [LoadIsland, InteractionIsland, Banner] },
	render: ({ children, metadata, headContent }: HtmlTemplateProps<ReactNode>) => (
		<html lang="en">
			<head>
				<meta charSet="utf-8" />
				<title>{metadata.title}</title>
				<link rel="icon" href="data:," />
				{headContent}
			</head>
			<body>
				<LoadIsland name="html-load" />
				<Banner name="html-banner" />
				<InteractionIsland name="html-interaction" />
				{children}
			</body>
		</html>
	),
});
