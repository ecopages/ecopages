import { eco } from '@ecopages/core';
import { BaseLayout } from '@/layouts/base-layout.kita';

export default eco.page({
	layout: BaseLayout,
	metadata: () => ({ title: 'About', description: 'About under a Base Path' }),
	render: () => (
		<div data-testid="about-page">
			<h1>About</h1>
		</div>
	),
});
