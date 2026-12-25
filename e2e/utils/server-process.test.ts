import { createServer } from 'node:net';
import { networkInterfaces } from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { stopProcessTree } from './process-tree.ts';
import {
	isOk,
	isPortFree,
	reservePort,
	spawnServer,
	waitForResponse,
	waitForServedOrigin,
	waitUntil,
	type ServerProcess,
} from './server-process.ts';

/** Whether the host has `::1`; a default Docker container has not. */
const hasIpv6Loopback = Object.values(networkInterfaces())
	.flat()
	.some((network) => network?.address === '::1');

/** A Node server that logs the ready line, and answers 503 until `readyAfterMs` passed, then 200 with `ready`. */
const delayedServer = (readyAfterMs: number) => `
const started = Date.now();
require('node:http')
	.createServer((request, response) => {
		const ready = Date.now() - started >= ${readyAfterMs};
		response.writeHead(ready ? 200 : 503).end(ready ? 'ready' : 'starting');
	})
	.listen(0, '127.0.0.1', function () {
		console.log('Node server running at http://127.0.0.1:' + this.address().port);
	});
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
		const server = start(delayedServer(500));
		const origin = await waitForServedOrigin(server, { timeoutMs: 10_000 });

		const response = await waitForResponse(server, `${origin}/`, { ready: isOk, timeoutMs: 10_000 });

		expect(response.status).toBe(200);
		expect(await response.text()).toBe('ready');
	});

	it('fails with the output as soon as the server exits, well before the deadline', async () => {
		const server = start("console.error('boom: no config'); process.exit(3);");
		const startedAt = Date.now();

		await expect(
			waitForResponse(server, `http://127.0.0.1:${await reservePort()}/`, { ready: () => false }),
		).rejects.toThrow(/exited \(3\)[\s\S]*boom: no config/u);
		expect(Date.now() - startedAt).toBeLessThan(10_000);
	});

	it('fails at the deadline when the condition never holds', async () => {
		const server = start(delayedServer(60_000));
		const origin = await waitForServedOrigin(server, { timeoutMs: 10_000 });

		await expect(waitForResponse(server, `${origin}/`, { ready: isOk, timeoutMs: 1_000 })).rejects.toThrow(
			/Timed out after 1000 ms waiting for a ready answer/u,
		);
	});

	it('fails to find an origin when the server exits before it listens', async () => {
		const exited = start("console.error('port taken'); process.exit(1);");

		await expect(waitForServedOrigin(exited)).rejects.toThrow(/exited \(1\)[\s\S]*port taken/u);
	});

	it('fails at once when ecopages dev reports a failed start and stays alive', async () => {
		const supervisor = start(
			`console.error('listen EADDRINUSE ::1:4000');
			console.error('The development server exited with code 1.');
			setInterval(() => {}, 1000);`,
		);
		const startedAt = Date.now();

		await expect(waitForServedOrigin(supervisor)).rejects.toThrow(/failed to start[\s\S]*EADDRINUSE ::1:4000/u);
		expect(supervisor.hasEnded()).toBe(false);
		expect(Date.now() - startedAt).toBeLessThan(10_000);
	});

	it('fails when the command cannot start', async () => {
		const server = spawnServer('ecopages-no-such-command', []);
		servers.push(server);

		await expect(waitUntil(server, 'nothing', () => undefined)).rejects.toThrow(/ENOENT/u);
	});

	describe('reservePort', () => {
		/** Listens on `port` of `address` for the length of `use`. */
		async function whileTaken(port: number, address: string, use: () => Promise<void>): Promise<void> {
			const holder = createServer();
			await new Promise<void>((resolve, reject) => {
				holder.once('error', reject);
				holder.listen({ port, host: address, ipv6Only: true }, resolve);
			});
			try {
				await use();
			} finally {
				await new Promise((resolve) => holder.close(resolve));
			}
		}

		it.each(hasIpv6Loopback ? ['127.0.0.1', '::1'] : ['127.0.0.1'])(
			'counts a port that is taken on %s only as taken',
			async (address) => {
				const port = await reservePort();
				expect(await isPortFree(port)).toBe(true);

				await whileTaken(port, address, async () => expect(await isPortFree(port)).toBe(false));
			},
		);

		it.skipIf(!hasIpv6Loopback)('skips a port that is taken on ::1 only', async () => {
			const taken = (await reservePort()) + 1;

			await whileTaken(taken, '::1', async () => expect(await reservePort()).not.toBe(taken));
		});

		it('picks below the ports the OS gives to outgoing connections, from another block per worker', async () => {
			const ports: number[] = [];
			for (const worker of ['0', '1', '2']) {
				vi.stubEnv('TEST_PARALLEL_INDEX', worker);
				ports.push(await reservePort());
			}

			expect(Math.max(...ports)).toBeLessThan(32_768);
			expect(new Set(ports.map((port) => Math.floor(port / 200))).size).toBe(3);
		});
	});
});
