/** @jsxImportSource @solidjs/web */
import { eco } from '@ecopages/core';
import { HttpError } from '@ecopages/core/errors';
import type { JSX } from '@solidjs/web';

export default eco.page<object, JSX.Element>({
	cache: 'dynamic',
	stream: true,
	metadata: () => ({ title: 'missing', description: 'missing' }),
	render: () => {
		throw HttpError.NotFound('No such report');
	},
});
