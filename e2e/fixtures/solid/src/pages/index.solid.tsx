/** @jsxImportSource @solidjs/web */
import { eco } from '@ecopages/core';
import type { JSX } from '@solidjs/web';

export default eco.page<object, JSX.Element>({
	metadata: () => ({ title: 'Solid', description: 'Solid' }),
	render: () => <a href="/finished/">Finished</a>,
});
