/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { HttpError } from '@ecopages/core/errors';

export default eco.page<object, ReactNode>({
	cache: 'dynamic',
	stream: true,
	metadata: () => ({ title: 'missing', description: 'missing' }),
	render: () => {
		throw HttpError.NotFound('No such report');
	},
});
