import { eco, withBasePath } from '@ecopages/core';
import { BaseLayout } from '@/layouts/base-layout.kita';

export default eco.page({
	layout: BaseLayout,
	metadata: () => ({ title: 'Home', description: 'Home under a Base Path' }),
	render: () => (
		<div data-testid="home-page">
			<h1>Home</h1>
			<img src={withBasePath('/images/logo.svg')} alt="Logo" data-testid="logo" />
		</div>
	),
});
