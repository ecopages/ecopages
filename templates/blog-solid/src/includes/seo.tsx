import { toAbsoluteUrl, toPagePath, withBasePath, type PageMetadataProps } from '@ecopages/core';
import { Show } from 'solid-js';

const toCanonical = (url: string | undefined) =>
	url?.startsWith('/') && !url.startsWith('//') ? toAbsoluteUrl(toPagePath(url)) : url;

export function Seo(props: PageMetadataProps) {
	return (
		<>
			<title>{props.title}</title>
			<link
				rel="icon"
				type="image/svg+xml"
				href={withBasePath('/favicon/favicon-light.svg')}
				media="(prefers-color-scheme: light)"
			/>
			<link
				rel="icon"
				type="image/svg+xml"
				href={withBasePath('/favicon/favicon-dark.svg')}
				media="(prefers-color-scheme: dark)"
			/>
			<link rel="apple-touch-icon" sizes="180x180" href={withBasePath('/favicon/apple-touch-icon.png')} />
			<link rel="manifest" href={withBasePath('/favicon/site.webmanifest')} />
			<link rel="alternate" type="application/rss+xml" title="EcoBlog" href={withBasePath('/rss.xml')} />
			<link rel="robots" href={withBasePath('/robots.txt')} />
			<meta name="description" content={props.description} />
			<Show when={props.keywords?.length}>
				<meta name="keywords" content={props.keywords?.join(',')} />
			</Show>
			<meta property="og:title" content={props.title} />
			<meta property="og:description" content={props.description} />
			<meta name="twitter:title" content={props.title} />
			<meta name="twitter:description" content={props.description} />
			<Show when={toCanonical(props.url)}>{(url) => <link rel="canonical" href={url()} />}</Show>
		</>
	);
}
