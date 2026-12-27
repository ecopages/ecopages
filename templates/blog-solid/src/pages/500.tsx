import { eco, type ErrorPageTemplateProps, isDevelopmentRuntime, withBasePath } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { BaseLayout } from '@/layouts/base-layout';
import './500.css';

export default eco.page<ErrorPageTemplateProps, JSX.Element>({
	layout: BaseLayout,
	metadata: () => ({ title: 'Something went wrong', description: 'The server hit an unexpected error.' }),

	render: (props) => (
		<div class="error500">
			<h1>500 - Something went wrong</h1>
			<p>
				{(isDevelopmentRuntime() && props.message) || 'Our server hit an unexpected error. Please try again.'}
			</p>
			<a href={withBasePath('/')}>Back to the home page</a>
			<Show when={isDevelopmentRuntime() && props.stack}>
				<pre class="error500__stack">{props.stack}</pre>
			</Show>
		</div>
	),
});
