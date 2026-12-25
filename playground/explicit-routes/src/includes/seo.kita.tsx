import { toAbsoluteUrl, toPagePath, type PageMetadataProps } from '@ecopages/core';

export function Seo({ title, description, image, url, keywords }: PageMetadataProps) {
	const imageUrl = image?.startsWith('/') ? toAbsoluteUrl(image) : image;
	const canonical = url?.startsWith('/') ? toAbsoluteUrl(toPagePath(url)) : url;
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
			{keywords?.length ? <meta name="keywords" content={keywords.join(',')} /> : null}
			<meta property="og:title" content={title} />
			<meta property="og:description" content={description} />
			{imageUrl ? <meta property="og:image" content={imageUrl} /> : null}
			<meta name="twitter:title" content={title} />
			<meta name="twitter:description" content={description} />
			{canonical ? <link rel="canonical" href={canonical} /> : null}
		</>
	);
}
