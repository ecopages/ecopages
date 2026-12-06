import { request as httpRequest } from 'node:http';
import { connect, createServer, type AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { DEV_START_ERROR_HEADER, serveDevStartError } from './dev-start-error-server.js';

async function freePort(): Promise<number> {
	const probe = createServer();
	await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
	const { port } = probe.address() as AddressInfo;
	await new Promise<void>((resolve) => probe.close(() => resolve()));
	return port;
}

function get(port: number, host?: string) {
	return new Promise<{ status: number; headers: Record<string, unknown>; body: string }>((resolve, reject) => {
		const headers = host ? { host } : undefined;
		const req = httpRequest({ host: '127.0.0.1', port, path: '/dynamic', headers }, (response) => {
			let body = '';
			response.setEncoding('utf8');
			response.on('data', (chunk: string) => (body += chunk));
			response.on('end', () => resolve({ status: response.statusCode ?? 0, headers: response.headers, body }));
		});
		req.on('error', reject);
		req.end();
	});
}

describe('serveDevStartError', () => {
	const pages: Array<{ close(): Promise<void> }> = [];

	afterEach(async () => {
		for (const page of pages.splice(0)) await page.close();
	});

	it('answers every path with the exit code and the output the child wrote, marked as the error page', async () => {
		const port = await freePort();
		let output = 'first line\n';
		const page = await serveDevStartError({
			hostname: '127.0.0.1',
			port,
			exitCode: 1,
			readOutput: () => output,
		});
		pages.push(page);
		output += '\u001B[31mSyntaxError: Unexpected token <script>\u001B[0m\n';

		const response = await get(port);

		expect(page.origin).toBe(`http://127.0.0.1:${port}`);
		expect(response.status).toBe(503);
		expect(response.headers[DEV_START_ERROR_HEADER]).toBe('1');
		expect(response.headers['cache-control']).toBe('no-store');
		expect(response.body).toContain('exited with code 1');
		expect(response.body).toContain('first line');
		expect(response.body).toContain('SyntaxError: Unexpected token &lt;script&gt;');
		expect(response.body).not.toContain('\u001B[31m');
	});

	it.each([
		['localhost:3000', undefined],
		['[::1]:3000', undefined],
		['app.test:3000', 'http://app.test:3000'],
	])('answers the host %s, as the dev server would', async (host, baseUrl) => {
		const port = await freePort();
		const page = await serveDevStartError({
			hostname: '127.0.0.1',
			port,
			baseUrl,
			exitCode: 1,
			readOutput: () => '',
		});
		pages.push(page);

		expect((await get(port, host)).status).toBe(503);
	});

	it('refuses a host the dev server does not serve, without the output', async () => {
		const port = await freePort();
		const page = await serveDevStartError({
			hostname: '127.0.0.1',
			port,
			baseUrl: 'http://app.test:3000',
			exitCode: 1,
			readOutput: () => 'Error: /Users/someone/project/eco.config.ts',
		});
		pages.push(page);

		const response = await get(port, 'evil.example');

		expect(response.status).toBe(400);
		expect(response.headers[DEV_START_ERROR_HEADER]).toBeUndefined();
		expect(response.body).not.toContain('eco.config.ts');
	});

	it('frees the port once close resolves, even while a request is half sent', async () => {
		const port = await freePort();
		const page = await serveDevStartError({ hostname: '127.0.0.1', port, exitCode: 1, readOutput: () => '' });
		const client = connect(port, '127.0.0.1');
		client.on('error', () => {});
		await new Promise<void>((resolve) => client.write('GET / HTTP/1.1\r\nHost: 127.0.0.1\r\n', () => resolve()));
		await get(port);

		await page.close();

		const reuse = createServer();
		await new Promise<void>((resolve, reject) => {
			reuse.once('error', reject);
			reuse.listen(port, '127.0.0.1', resolve);
		});
		await new Promise<void>((resolve) => reuse.close(() => resolve()));
		client.destroy();
	});

	it('rejects when the port is taken', async () => {
		const taken = createServer();
		await new Promise<void>((resolve) => taken.listen(0, '127.0.0.1', resolve));
		const { port } = taken.address() as AddressInfo;

		await expect(
			serveDevStartError({ hostname: '127.0.0.1', port, exitCode: 1, readOutput: () => '' }),
		).rejects.toMatchObject({ code: 'EADDRINUSE' });

		await new Promise<void>((resolve) => taken.close(() => resolve()));
	});
});
