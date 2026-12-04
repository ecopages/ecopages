import { afterEach, expect, it } from 'vitest';
import { prepareNavigationHead } from '@ecopages/core/client';

const STYLESHEET = '/packages/core/src/router/client/navigation-head.fixture.css';

afterEach(() => {
	document.head.replaceChildren();
});

it('records the server head when it loads, so a navigation keeps a style a library inserted at runtime', async () => {
	document.head.innerHTML = `<title>First</title><link rel="stylesheet" href="${STYLESHEET}">`;
	await import('../src/page-bootstrap.ts');
	const runtimeStyle = document.createElement('style');
	runtimeStyle.setAttribute('data-emotion', 'css');
	runtimeStyle.textContent = '.css-runtime { color: red; }';
	document.head.append(runtimeStyle);

	const update = await prepareNavigationHead(
		new DOMParser().parseFromString('<html><head><title>Second</title></head><body></body></html>', 'text/html'),
	);
	update.commit();

	expect(document.head.querySelector('link[rel="stylesheet"]')).toBeNull();
	expect(runtimeStyle.isConnected).toBe(true);
});
