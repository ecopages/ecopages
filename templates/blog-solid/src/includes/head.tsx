import type { PageHeadProps } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { Seo } from '@/includes/seo';
import '../styles/tailwind.css';

export function Head(props: PageHeadProps<JSX.Element>) {
	return (
		<head>
			<meta charset="UTF-8" />
			<meta name="viewport" content="width=device-width, initial-scale=1" />
			<Seo {...props.metadata} />
			{props.children}
		</head>
	);
}
