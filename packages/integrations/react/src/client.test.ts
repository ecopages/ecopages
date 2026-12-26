import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { ServerFunctionError, useRefresh } from './client.ts';

it('loads without the option, and useRefresh() says what it needs', () => {
	const Button = () => createElement('button', { onClick: useRefresh().refresh });

	expect(ServerFunctionError).toBeTypeOf('function');
	expect(() => renderToStaticMarkup(createElement(Button))).toThrow(/serverComponent\(\{ refresh \}\)/);
});
