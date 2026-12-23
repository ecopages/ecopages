import path from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { expect, test } from '../../base-test.ts';

const outputDir = path.join(import.meta.dirname, 'dist-endpoints-only-e2e');
const clientDir = path.join(outputDir, 'client');

test.describe('An app whose only handlers are endpoint files, beside a Generated File', () => {
	test('builds the server bundle for `ecopages start`', () => {
		expect(existsSync(path.join(outputDir, 'server/manifest.json'))).toBe(true);
	});

	test('writes no HTML and no sitemap row for an endpoint file', () => {
		expect(existsSync(path.join(clientDir, 'api/users'))).toBe(false);
		const sitemap = readFileSync(path.join(clientDir, 'sitemap.xml'), 'utf8');
		expect(sitemap).toContain('<urlset');
		expect(sitemap).not.toContain('/api/users');
	});

	test('answers a GET on the endpoint from the production server', async ({ request }) => {
		const response = await request.get('/health');

		expect(response.status()).toBe(200);
		expect(await response.json()).toEqual({ status: 'ok' });
	});

	test('serves a Generated File from the build without importing it, and answers 404 for a path it does not list', async ({
		request,
	}) => {
		const listed = await request.get('/notes/listed.txt');
		expect(listed.status()).toBe(200);
		expect(await listed.text()).toBe('note listed');

		expect((await request.get('/notes/%6cisted.txt')).status()).toBe(200);
		expect((await request.get('/notes/unlisted.txt')).status()).toBe(404);
		const head = await request.head('/notes/listed.txt');
		expect(head.status()).toBe(200);
		expect(await head.text()).toBe('');
		expect((await request.get('/notes/listed%2Fextra.txt')).status()).toBe(404);
	});

	test('answers a GET on a dynamic endpoint with its params', async ({ request }) => {
		const response = await request.get('/api/users/5');

		expect(response.status()).toBe(200);
		expect(await response.json()).toEqual({ id: '5' });
	});
});
