/** @jsxImportSource @solidjs/web */
import { eco } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { SHARED_TEXT } from '../lib/shared-text.ts';

export default eco.page<object, JSX.Element>({
	cache: 'dynamic',
	dependencies: { scripts: ['../components/shared-text.script.ts'] },
	metadata: () => ({ title: 'Shared text', description: 'A Page and a script that read one module' }),
	render: () => <h1>{SHARED_TEXT}</h1>,
});
