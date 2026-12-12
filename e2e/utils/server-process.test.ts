import { afterEach, describe, expect, it } from 'vitest';
import { stopProcessTree } from './process-tree.ts';
import { isOk, reservePort, spawnServer, waitForResponse, waitUntil, type ServerProcess } from './server-process.ts';

/** A Node server that answers 503 until `readyAfterMs` passed, then 200 with `ready`. */
const delayedServer = (port: number, readyAfterMs: number) => `
const started = Date.now();
require('node:http')
	.createServer((request, response) => {
		const ready = Date.now() - started >= ${readyAfterMs};
		response.writeHead(ready ? 200 : 503).end(ready ? 'ready' : 'starting');
	})
	.listen(${port}, '127.0.0.1', () => console.log('listening'));
`;

describe('server-process', () => {
	const servers: ServerProcess[] = [];

	afterEach(async () => {
		for (const server of servers.splice(0)) await stopProcessTree(server.child);
	});

	function start(script: string): ServerProcess {
		const server = spawnServer(process.execPath, ['-e', script]);
		servers.push(server);
		return server;
	}

	it('waits for the response the condition accepts, whose body stays readable', async () => {
		const port = await reservePort();
		const server = start(delayedServer(port, 500));

		const response = await waitForResponse(server, `http://127.0.0.1:${port}/`, { ready: isOk, timeoutMs: 10_000 });

		expect(response.status).toBe(200);
		expect(await response.text()).toBe('ready');
		expect(server.output()).toContain('listening');
	});

	it('fails with the output as soon as the server exits, well before the deadline', async () => {
		const server = start("console.error('boom: no config'); process.exit(3);");
		const startedAt = Date.now();

		await expect(waitForResponse(server, `http://127.0.0.1:${await reservePort()}/`)).rejects.toThrow(
			/exited \(3\)[\s\S]*boom: no config/u,
		);
		expect(Date.now() - startedAt).toBeLessThan(10_000);
	});

	it('fails at the deadline when the condition never holds', async () => {
		const port = await reservePort();
		const server = start(delayedServer(port, 60_000));

		await expect(
			waitForResponse(server, `http://127.0.0.1:${port}/`, { ready: isOk, timeoutMs: 1_000 }),
		).rejects.toThrow(/Timed out after 1000 ms waiting for a ready answer/u);
	});

	it('fails when the command cannot start', async () => {
		const server = spawnServer('ecopages-no-such-command', []);
		servers.push(server);

		await expect(waitUntil(server, 'nothing', () => undefined)).rejects.toThrow(/ENOENT/u);
	});
});
