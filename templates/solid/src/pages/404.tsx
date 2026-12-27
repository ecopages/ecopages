import { eco, type ErrorPageTemplateProps, withBasePath } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { BaseLayout } from '@/layouts/base-layout';
import './404.css';

export default eco.page<ErrorPageTemplateProps, JSX.Element>({
	layout: BaseLayout,
	metadata: () => ({ title: 'Page not found', description: 'The page you are looking for does not exist.' }),

	render: () => (
		<div class="error404">
			<h1>404 - Page Not Found</h1>
			<p>The page you are looking for does not exist.</p>
			<p>
				<a href={withBasePath('/')}>Back to the home page</a>
			</p>
		</div>
	),
});
