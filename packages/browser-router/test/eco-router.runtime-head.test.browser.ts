import { describe, expect, it } from 'vitest';
import { clearNavigationHtmlCache } from '@ecopages/core/client';
import { createRouter } from '../src/client/eco-router';
import { htmlFetchResponse, installEcoRouterTestHooks, type EcoRouterTestFixtures } from './eco-router.harness';

const STYLESHEET = '/packages/core/src/router/client/navigation-head.fixture.css';

describe('EcoRouter and head elements the page inserted at runtime', () => {
	const fixtures: EcoRouterTestFixtures = { router: null, fetchSpy: null };
	installEcoRouterTestHooks(fixtures);

	it('keeps a style a CSS-in-JS library inserted when a navigation drops a stylesheet the server rendered', async () => {
		clearNavigationHtmlCache();
		document.head.innerHTML = `<title>First</title><link rel="stylesheet" href="${STYLESHEET}">`;
		fixtures.fetchSpy?.mockImplementation(async () =>
			htmlFetchResponse(
				'<html><head><title>Second</title></head><body><div id="content">Second</div></body></html>',
			),
		);
		fixtures.router = createRouter({ prefetch: false });
		const runtimeStyle = document.createElement('style');
		runtimeStyle.setAttribute('data-emotion', 'css');
		runtimeStyle.textContent = '.css-runtime { color: red; }';
		document.head.append(runtimeStyle);

		await fixtures.router.navigate('/second');

		expect(document.title).toBe('Second');
		expect(document.head.querySelector('link[rel="stylesheet"]')).toBeNull();
		expect(runtimeStyle.isConnected).toBe(true);
	});
});
