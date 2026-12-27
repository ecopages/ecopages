import { eco } from '@ecopages/core';

export default eco.page({
	cache: 'dynamic',
	metadata: () => ({ title: 'Boom', description: 'Boom' }),
	render: () => {
		throw new Error('boom');
	},
});
