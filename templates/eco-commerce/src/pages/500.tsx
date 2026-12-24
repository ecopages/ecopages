import { eco, isDevelopmentRuntime, type ErrorPageTemplateProps } from '@ecopages/core';
import { BaseLayout } from '@/layouts/base-layout/base-layout';
import { pageTitle } from '@/lib/store';

export default eco.page({
	layout: BaseLayout,
	metadata: () => ({ title: pageTitle('Something went wrong'), description: 'The page failed to render.' }),
	render: ({ message }: ErrorPageTemplateProps) => (
		<header class="page-header">
			<h1>Something went wrong</h1>
			<p>The page failed to render. Try again in a moment.</p>
			{isDevelopmentRuntime() && message ? <pre>{message}</pre> : null}
		</header>
	),
});
