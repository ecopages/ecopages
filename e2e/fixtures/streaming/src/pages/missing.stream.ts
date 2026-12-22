import { eco } from '@ecopages/core';
import { HttpError } from '@ecopages/core/errors';

export default eco.page({
	cache: 'dynamic',
	stream: true,
	metadata: () => ({ title: 'Missing', description: 'Missing' }),
	render: () => {
		throw HttpError.NotFound('No such report');
	},
});
