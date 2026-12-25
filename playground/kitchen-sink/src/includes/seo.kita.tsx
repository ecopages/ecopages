import type { PageMetadataProps } from '@ecopages/core';

const baseUrl = process.env.ECOPAGES_BASE_URL ?? 'http://localhost:3000';
const withBaseUrl = (path: string) => `${baseUrl}/${path.replace(/^\//u, '')}`;

export function Seo({ title, description, url, keywords }: PageMetadataProps) {
	return (
		<>
			<title safe>{title}</title>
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
			<meta name="description" content={description} />
			{keywords?.length ? ((<meta name="keywords" content={keywords.join(',')} />) as 'safe') : null}
			<meta property="og:title" content={title} />
			<meta property="og:description" content={description} />
			<meta name="twitter:title" content={title} />
			<meta name="twitter:description" content={description} />
			{url ? ((<link rel="canonical" href={withBaseUrl(url)} />) as 'safe') : null}
		</>
	);
}
