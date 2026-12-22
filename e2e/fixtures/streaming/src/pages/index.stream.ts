import { eco } from '@ecopages/core';
import { BaseLayout } from '../layouts/base.layout.stream.ts';

export default eco.page({
	layout: BaseLayout,
	metadata: () => ({ title: 'Home', description: 'Home' }),
	render: () => '<h1>Home</h1>',
});
