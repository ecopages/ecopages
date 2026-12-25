import { eco } from '@ecopages/core';
import type { ErrorPageTemplateProps } from '@ecopages/core';
import { BaseLayout } from '@/layouts/base-layout';
import './500.css';

export default eco.page({
	layout: BaseLayout,
	metadata: () => ({ title: 'Something went wrong', description: 'The server hit an unexpected error.' }),

	render: ({ message, stack }: ErrorPageTemplateProps) => {
		return (
			<div class="error500">
				<h1>500 - Internal Server Error</h1>
				<p safe>{message ?? 'Something went wrong while rendering this page.'}</p>
				{stack ? (
					<pre class="error500__stack" safe>
						{stack}
					</pre>
				) : null}
			</div>
		);
	},
});
