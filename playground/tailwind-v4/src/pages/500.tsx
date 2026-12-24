import { eco } from '@ecopages/core';
import type { ErrorPageTemplateProps } from '@ecopages/core';
import { BaseLayout } from '@/layouts/base-layout';

export default eco.page({
	dependencies: {
		stylesheets: ['./500.css'],
	},

	render: ({ message, stack }: ErrorPageTemplateProps) => {
		return (
			<BaseLayout>
				<div className="error500">
					<h1>500</h1>
					<p>{message ?? 'Something went wrong'}</p>
					{stack ? <pre className="error500__stack">{stack}</pre> : null}
					<a href="/">← Back to Home</a>
				</div>
			</BaseLayout>
		);
	},
});
