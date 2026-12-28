import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { useRouter } from '@ecopages/react/router';
import { EcoRouter, PageContent } from './router.ts';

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

describe('useRouter on the server', () => {
	it('reports no running navigation without an EcoRouter', () => {
		const Probe = () => createElement('p', null, `navigating: ${useRouter().isNavigating}`);

		expect(renderToString(createElement(Probe))).toBe('<p>navigating: false</p>');
	});

	it('refuses to navigate while rendering', () => {
		const Redirect = () => {
			void useRouter().navigate('/login');
			return null;
		};

		expect(() => renderToString(createElement(Redirect))).toThrow(
			"useRouter().navigate('/login') was called during server rendering",
		);
	});
});
