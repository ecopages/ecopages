import { eco } from '@ecopages/core';

export default eco.page({
	metadata: () => ({ title: 'Static view', description: 'Static view' }),
	render: () => <h1>Static 1</h1>,
});
