import { eco } from '@ecopages/core';
import { BaseLayout } from '@/layouts/base-layout.kita';

export default eco.page({
	layout: BaseLayout,
	metadata: () => ({ title: 'Not found', description: 'Not found' }),
	render: () => <h1 data-testid="not-found-page">404 - Page Not Found</h1>,
});
