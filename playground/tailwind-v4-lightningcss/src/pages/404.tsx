import { eco } from '@ecopages/core';
import { BaseLayout } from '@/layouts/base-layout';

export default eco.page({
	dependencies: {
		stylesheets: ['./404.css'],
	},

	render: () => {
		return (
			<BaseLayout>
				<div className="error404">
					<h1>404</h1>
					<p>Page Not Found</p>
					<a href="/">← Back to Home</a>
				</div>
			</BaseLayout>
		);
	},
});
