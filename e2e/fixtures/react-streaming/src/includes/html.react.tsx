/** @jsxImportSource react */
import { eco, type HtmlTemplateProps } from '@ecopages/core';
import { EcoPropsScript } from '@ecopages/react-router';
import type { ReactNode } from 'react';
import { Slow } from '../components/slow.react.tsx';
import { waitFor } from '../lib/gates.ts';

const hasRouter = process.env.ECOPAGES_E2E_REACT_ROUTER === 'true';

/** Shows a slow footer of its own to a request with a `footer` query. */
export default eco.html<ReactNode>({
	render: ({ children, metadata, headContent, pageProps, pageModuleUrl }: HtmlTemplateProps<ReactNode>) => {
		const query = pageProps?.query as Record<string, string | undefined> | undefined;
		return (
			<html lang="en">
				<head>
					<meta charSet="utf-8" />
					<title>{metadata.title}</title>
					{headContent}
					{hasRouter && <EcoPropsScript data={pageProps ?? {}} moduleUrl={pageModuleUrl} />}
				</head>
				<body>
					{children}
					{query?.footer && (
						<Slow name="footer" after={waitFor(query.gate, 'footer')}>
							<footer data-testid="footer">Footer content</footer>
						</Slow>
					)}
				</body>
			</html>
		);
	},
});
