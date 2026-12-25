/** @jsxImportSource @solidjs/web */
import { eco } from '@ecopages/core';
import type { JSX } from '@solidjs/web';

export default eco.page<object, JSX.Element>({
	cache: 'dynamic',
	stream: true,
	metadata: () => ({ title: 'Broken', description: 'Broken' }),
	render: () => {
		throw new Error('The shell failed');
	},
});
