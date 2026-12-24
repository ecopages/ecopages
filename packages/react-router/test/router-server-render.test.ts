import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { EcoRouter, PageContent } from '../src/router.ts';

describe('EcoRouter on the server', () => {
	it('renders the page while a server DOM defines a window without a location', () => {
		vi.stubGlobal('window', {});
		const page = () => createElement('p', null, 'page');

		const html = renderToString(
			createElement(EcoRouter, { page, pageProps: {}, children: createElement(PageContent) }),
		);

		expect(html).toBe('<p>page</p>');
	});
});
