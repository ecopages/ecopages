import { eco, type HtmlTemplateProps } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { Head } from '@/includes/head';

const themeScript = `(function(){const s=localStorage.getItem('theme');const p=s==='light'||s==='dark'||s==='system'?s:'system';const t=p==='system'?(window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):p;document.documentElement.setAttribute('data-theme',t);if(t==='dark'){document.documentElement.classList.add('dark')}else{document.documentElement.classList.remove('dark')}})();`;

const HtmlTemplate = eco.html<JSX.Element>({
	dependencies: {
		scripts: [{ content: themeScript }],
	},

	render: (props: HtmlTemplateProps<JSX.Element>) => (
		<html lang={props.language ?? 'en'}>
			<Head metadata={props.metadata}>{props.headContent}</Head>
			<body>{props.children}</body>
		</html>
	),
});

export default HtmlTemplate;
