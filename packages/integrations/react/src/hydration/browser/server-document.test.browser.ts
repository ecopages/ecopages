import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyServerHead } from './server-document.ts';

type MarkedDocument = { dataset: DOMStringMap };

function parseDocument(head: string): Document {
	return new DOMParser().parseFromString(
		`<!DOCTYPE html><html><head>${head}</head><body></body></html>`,
		'text/html',
	);
}

/** A classic script that counts its runs on the root element. */
function countingScript(name: string): string {
	const source = `document.documentElement.dataset.${name} = String(Number(document.documentElement.dataset.${name} ?? 0) + 1);`;
	return `<script src="data:text/javascript,${encodeURIComponent(source)}"></script>`;
}

afterEach(() => {
	document.head.replaceChildren();
	delete document.documentElement.dataset.kept;
	delete document.documentElement.dataset.added;
	vi.restoreAllMocks();
});

describe('applyServerHead', () => {
	it('runs a script the head of the server render gains, once, and not one the page already has', async () => {
		const root = document.documentElement as unknown as MarkedDocument;
		await expect(applyServerHead(parseDocument(countingScript('kept')))).resolves.toBe(true);
		await vi.waitFor(() => expect(root.dataset.kept).toBe('1'));

		await expect(
			applyServerHead(parseDocument(`${countingScript('kept')}${countingScript('added')}`)),
		).resolves.toBe(true);

		await vi.waitFor(() => expect(root.dataset.added).toBe('1'));
		expect(root.dataset.kept).toBe('1');
	});

	it('changes nothing and answers false when the head cannot change in place', async () => {
		const first = '/packages/core/src/router/client/navigation-head.fixture.css';
		const second = '/packages/core/src/router/client/navigation-head-order.fixture.css';
		document.head.innerHTML = `<link rel="stylesheet" href="${first}" data-eco-persist><link rel="stylesheet" href="${second}">`;
		const before = document.head.innerHTML;

		await expect(
			applyServerHead(
				parseDocument(`<link rel="stylesheet" href="${second}"><link rel="stylesheet" href="${first}">`),
			),
		).resolves.toBe(false);
		expect(document.head.innerHTML).toBe(before);
	});
});
