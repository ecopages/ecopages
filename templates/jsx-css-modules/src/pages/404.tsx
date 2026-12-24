import { eco, withBasePath } from '@ecopages/core';
import { BaseLayout } from '@/layouts/base-layout';
import styles from './404.module.css';

export default eco.page({
	layout: BaseLayout,
	metadata: () => ({ title: 'Page not found', description: 'The page you are looking for does not exist.' }),

	render: () => {
		return (
			<div class={styles.root}>
				<h1>404 - Page Not Found</h1>
				<p>The page you are looking for does not exist.</p>
				<p>
					<a href={withBasePath('/')}>Go back home</a>
				</p>
			</div>
		);
	},
});
