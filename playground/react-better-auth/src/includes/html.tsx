import { eco } from '@ecopages/core';
import { Head } from '@/includes/head';
import type { ReactNode } from 'react';

const themeScript = `(function(){const s=localStorage.getItem('theme');const p=s==='light'||s==='dark'||s==='system'?s:'system';const t=p==='system'?(window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):p;document.documentElement.setAttribute('data-theme',t);if(t==='dark'){document.documentElement.classList.add('dark')}else{document.documentElement.classList.remove('dark')}})();`;

const announcementScript = `(function(){const d=localStorage.getItem('announcement-bar-dismissed');if(d){document.documentElement.setAttribute('data-announcement-dismissed','true')}})();`;

const HtmlTemplate = eco.html<ReactNode>({
	dependencies: {
		stylesheets: ['../styles/router.css', '../styles/app.css'],
		scripts: [{ content: themeScript }, { content: announcementScript }],
	},

	render: ({ children, metadata, headContent, language = 'en' }) => {
		return (
			<html lang={language} suppressHydrationWarning>
				<Head metadata={metadata}>{headContent}</Head>
				<body>{children}</body>
			</html>
		);
	},
});

export default HtmlTemplate;
