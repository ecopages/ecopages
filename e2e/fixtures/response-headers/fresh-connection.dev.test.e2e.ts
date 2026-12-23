import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, pageRequest, test } from '../../base-test.ts';

/** Covers `e2e/base-test.ts` with a server of its own; it runs in this folder's project because it needs no app. */
test('request and pageRequest() leave no connection for a later request to reuse', async ({ page, request }) => {
	let connections = 0;
	const server = createServer((_request, response) => response.end('ok')).on('connection', () => (connections += 1));
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
	try {
		for (const client of [request, pageRequest(page)]) {
			await client.get(url);
			await client.post(url, { headers: { accept: 'text/plain' } });
		}

		expect(connections).toBe(4);
	} finally {
		server.closeAllConnections();
		server.close();
	}
});
