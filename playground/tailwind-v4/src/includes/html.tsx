import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { Head } from '@/includes/head';

/** Sets the theme class before the first paint, so a dark page does not flash light while React loads. */
const themeScript = `(() => {
	const theme = localStorage.getItem('theme');
	const isDark = theme ? theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
	document.documentElement.classList.toggle('dark', isDark);
})();`;

const HtmlTemplate = eco.html<ReactNode>({
	dependencies: {
		stylesheets: ['../styles/tailwind.css'],
		scripts: [{ content: themeScript }],
	},

	render: ({ children, metadata, headContent, language = 'en' }) => {
		return (
			<html lang={language}>
				<Head metadata={metadata}>{headContent}</Head>
				<body>{children}</body>
			</html>
		);
	},
});

export default HtmlTemplate;
