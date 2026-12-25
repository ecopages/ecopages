import type { EcoComponent, PageMetadataProps } from '@ecopages/core';
import type { ReactNode } from 'react';

export const Seo: EcoComponent<PageMetadataProps, ReactNode> = ({ title, description, keywords }) => {
	return (
		<>
			<title>{title}</title>
			<link
				rel="icon"
				type="image/svg+xml"
				href="/favicon/favicon-light.svg"
				media="(prefers-color-scheme: light)"
			/>
			<link
				rel="icon"
				type="image/svg+xml"
				href="/favicon/favicon-dark.svg"
				media="(prefers-color-scheme: dark)"
			/>
			<link rel="apple-touch-icon" sizes="180x180" href="/favicon/apple-touch-icon.png" />
			<link rel="manifest" href="/favicon/site.webmanifest" />
			{description && <meta name="description" content={description} />}
			{keywords && <meta name="keywords" content={keywords.join(', ')} />}
		</>
	);
};
