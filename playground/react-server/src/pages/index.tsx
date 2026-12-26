import { eco } from '@ecopages/core';
import { CaseLayout } from '../layouts/case-layout';

export default eco.page({
	layout: { component: CaseLayout, props: () => ({ look: 'one page per case, in the links above.' }) },
	metadata: () => ({ title: 'Server parts and functions', description: 'Server parts and functions' }),
	render: () => <h1>Server parts and functions</h1>,
});
