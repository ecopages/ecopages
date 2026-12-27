import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { Agent, get, type IncomingMessage } from 'node:http';
import { createServer, type AddressInfo } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { path } from '@ecopages/file-system/path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

const repoRoot = path.fromFileUrl(new URL('../../../../../../', import.meta.url));
const cliPath = path.join(repoRoot, 'packages/ecopages/bin/cli.js');
const hasBun = spawnSync('bun', ['--version']).status === 0;

/**
 * Listens for the signals as a library with `signal-exit` and an app with `process.once()` do.
 *
 * @remarks
 * `/api/slow` answers only after a stop signal, and the `early` case lets the server listen only after one, so a test
 * does not depend on how fast the signal arrives. The `block` case gets a second signal that waits while its callback
 * blocks the event loop.
 */
const APP_FILES: Record<string, string> = {
	'eco.config.ts': `
import { defineConfig } from '@ecopages/core/config';
import { ecopagesJsxPlugin } from '@ecopages/ecopages-jsx';
export default defineConfig({ integrations: [ecopagesJsxPlugin()], build: { standalone: false } });
`,
	'app.ts': `
import { createApp } from '@ecopages/core/create-app';
import { Server } from 'node:net';
import { onExit } from 'signal-exit';
const { TEST_PORT, TEST_CASE } = process.env;
const signalled = new Promise((resolve) => {
	for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, resolve);
});
if (TEST_CASE === 'early') {
	const { listen } = Server.prototype;
	Server.prototype.listen = function (...args) {
		const keepAlive = setInterval(() => {}, 1000);
		signalled.then(() => {
			clearInterval(keepAlive);
			listen.apply(this, args);
		});
		console.log('start held');
		return this;
	};
}
onExit(() => console.log('signal-exit cleanup'));
process.once('SIGTERM', () => {
	console.log('own listener');
	if (TEST_CASE === 'own') setTimeout(() => process.exit(7), 700);
});
const app = await createApp({
	serverOptions: { hostname: 'localhost', port: Number(TEST_PORT) },
	stopSignals: TEST_CASE !== 'own',
});
app.get('/api/quick', async (ctx) => ctx.response.text('quick'));
app.get('/api/slow', async (ctx) => {
	console.log('slow started');
	await signalled;
	await new Promise((resolve) => setTimeout(resolve, 300));
	console.log('slow answered');
	return ctx.response.text('slow done');
});
app.get('/api/endless', async (ctx) => {
	ctx.request.signal.addEventListener('abort', () => console.log('stream aborted'));
	return new Response(new ReadableStream({
		start: (controller) => controller.enqueue(new TextEncoder().encode('first')),
	}));
});
app.websocket('/ws', {
	onMessage() {},
	async onClose() {
		await new Promise((resolve) => setTimeout(resolve, 200));
		console.log('websocket closed');
	},
});
app.onStop(async function closeDatabase() {
	if (TEST_CASE === 'block') {
		process.kill(process.pid, 'SIGINT');
		const end = performance.now() + 700;
		while (performance.now() < end);
	}
	if (TEST_CASE === 'fail') throw new Error('connection lost');
	if (TEST_CASE === 'hang') await new Promise(() => {});
	await new Promise((resolve) => setTimeout(resolve, 50));
	console.log('database closed');
});
await app.start();
`,
	'host.mjs': "await import('./dist/server/app.mjs');\n",
	'src/pages/index.tsx': `
import { eco } from '@ecopages/core';
export default eco.page({ render: () => '<main>home</main>' });
`,
	'src/includes/html.tsx': `
import type { HtmlTemplateProps } from '@ecopages/core';
import { eco } from '@ecopages/core';
export default eco.html({ render: ({ children }: HtmlTemplateProps) => \`<html><body>\${children}</body></html>\` });
`,
};

let appDir: string;
const running = new Set<ChildProcess>();

async function freePort(): Promise<number> {
	const probe = createServer().listen(0);
	await once(probe, 'listening');
	const { port } = probe.address() as AddressInfo;
	probe.close();
	await once(probe, 'close');
	return port;
}

async function launch(testCase = '', command: string[] = [cliPath, 'start', '--runtime', 'node']) {
	const port = await freePort();
	const origin = `http://localhost:${port}`;
	const child = spawn(process.execPath, command, {
		cwd: appDir,
		env: {
			...process.env,
			VITEST: '',
			NODE_ENV: 'production',
			ECOPAGES_BASE_URL: origin,
			TEST_PORT: String(port),
			TEST_CASE: testCase,
		},
		detached: true,
		stdio: ['ignore', 'pipe', 'pipe'],
	});
	running.add(child);
	let output = '';
	for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => (output += String(chunk)));
	const exited = once(child, 'close').then(([code, signal]) => {
		running.delete(child);
		return (code ?? signal) as number | string;
	});
	return {
		child,
		exited,
		origin,
		output: () => output,
		async printed(text: string) {
			await expect.poll(() => output, { timeout: 60_000, interval: 25 }).toContain(text);
		},
	};
}

async function start(testCase?: string, command?: string[]) {
	const server = await launch(testCase, command);
	await server.printed('running at');
	return server;
}

async function open(url: string, agent?: Agent): Promise<IncomingMessage> {
	return new Promise((resolve, reject) => {
		get(url, { agent }, resolve).once('error', reject);
	});
}

async function bodyOf(url: string, agent?: Agent): Promise<string> {
	const response = await open(url, agent);
	let body = '';
	for await (const chunk of response) body += String(chunk);
	return body;
}

/** Windows ends a process on `kill()` without a signal it can handle, so an orderly stop cannot be asked for there. */
describe.skipIf(process.platform === 'win32')('a production server on a stop signal', { timeout: 60_000 }, () => {
	beforeAll(() => {
		appDir = path.fromNative(mkdtempSync(path.join(repoRoot, '.orderly-stop-')));
		symlinkSync(path.join(repoRoot, 'node_modules/.pnpm/node_modules'), path.join(appDir, 'node_modules'), 'dir');
		for (const [name, content] of Object.entries(APP_FILES)) {
			mkdirSync(path.dirname(path.join(appDir, name)), { recursive: true });
			writeFileSync(path.join(appDir, name), content);
		}
		const build = spawnSync(process.execPath, [cliPath, 'build', '--runtime', 'node'], {
			cwd: appDir,
			env: { ...process.env, VITEST: '', NODE_ENV: 'production', TEST_PORT: '0' },
			encoding: 'utf8',
			timeout: 90_000,
		});
		expect(build.status, `${build.stdout}${build.stderr}`).toBe(0);
		expect(existsSync(path.join(appDir, 'dist/server/app.mjs'))).toBe(true);
	}, 120_000);

	afterEach(() => {
		for (const child of running) if (child.pid !== undefined) process.kill(-child.pid, 'SIGKILL');
		running.clear();
	});

	afterAll(() => {
		if (appDir) rmSync(appDir, { recursive: true, force: true });
	});

	const servers: Array<[name: string, command: string[], available: boolean]> = [
		['ecopages start', [cliPath, 'start', '--runtime', 'node'], true],
		['ecopages start on Bun', [cliPath, 'start', '--runtime', 'bun'], hasBun],
		['a program that imports app.mjs', ['host.mjs'], true],
	];
	for (const [name, command, available] of servers) {
		it.skipIf(!available)(
			`finishes an open request, runs onStop and exits with 0 beside other listeners: ${name}`,
			async () => {
				const { child, exited, origin, output, printed } = await start('', command);
				const agent = new Agent({ keepAlive: true });
				expect(await bodyOf(`${origin}/api/quick`, agent)).toBe('quick');
				const slow = bodyOf(`${origin}/api/slow`);
				await printed('slow started');

				const signalled = performance.now();
				child.kill('SIGTERM');

				expect(await slow).toBe('slow done');
				expect(await exited).toBe(0);
				expect(performance.now() - signalled).toBeLessThan(5_000);
				expect(output()).toMatch(
					/own listener[\s\S]*slow answered[\s\S]*database closed[\s\S]*signal-exit cleanup/u,
				);
				agent.destroy();
			},
		);
	}

	it('takes a Ctrl-C the terminal sends to the CLI and the server for one signal', async () => {
		const { child, exited, origin, printed } = await start();
		const slow = bodyOf(`${origin}/api/slow`);
		await printed('slow started');

		process.kill(-child.pid!, 'SIGINT');

		expect(await slow).toBe('slow done');
		expect(await exited).toBe(0);
	});

	for (const [runtime, available] of [
		['node', true],
		['bun', hasBun],
	] as const) {
		const command = [cliPath, 'start', '--runtime', runtime];

		it.skipIf(!available)(
			`closes a stream and a WebSocket still open after 6 seconds, waits for an async onClose, then runs onStop: ${runtime}`,
			async () => {
				const { child, exited, origin, output } = await start('', command);
				(await open(`${origin}/api/endless`)).on('error', () => {}).resume();
				const socket = new WebSocket(`${origin.replace('http', 'ws')}/ws`);
				await new Promise((resolve) => socket.addEventListener('open', resolve, { once: true }));

				const signalled = performance.now();
				child.kill('SIGTERM');

				expect(await exited).toBe(0);
				expect(performance.now() - signalled).toBeGreaterThan(5_500);
				expect(output()).toMatch(/stream aborted[\s\S]*database closed/u);
				expect(output()).toMatch(/websocket closed[\s\S]*database closed/u);
				expect(output()).not.toContain('MaxListenersExceededWarning');
			},
		);

		it.skipIf(!available)(
			`takes a signal that waited while a callback blocked for a repeated one: ${runtime}`,
			async () => {
				const { child, exited, output } = await start('block', command);

				child.kill('SIGINT');

				expect(await exited).toBe(0);
				expect(output()).toContain('database closed');
			},
		);
	}

	it('exits with 1 after 9 seconds when a callback hangs, and names it', async () => {
		const { child, exited, output } = await start('hang');

		const signalled = performance.now();
		child.kill('SIGTERM');

		expect(await exited).toBe(1);
		expect(performance.now() - signalled).toBeGreaterThan(8_500);
		expect(output()).toContain('onStop callback 1 (closeDatabase) did not end');
	});

	it('exits with 1 when a callback fails, and says why', async () => {
		const { child, exited, output } = await start('fail');

		child.kill('SIGTERM');

		expect(await exited).toBe(1);
		expect(output()).toContain('onStop callback 1 (closeDatabase) failed');
		expect(output()).toContain('connection lost');
	});

	it('ends at once on a second signal', async () => {
		const { child, exited, printed } = await start('hang');

		child.kill('SIGTERM');
		await printed('Received SIGTERM');
		await delay(600);
		child.kill('SIGTERM');

		expect(await exited).toBe(143);
	});

	it('runs onStop for a signal that comes while the app starts', async () => {
		const { child, exited, output, printed } = await launch('early');
		await printed('start held');

		child.kill('SIGTERM');

		expect(await exited).toBe(0);
		expect(output()).toContain('database closed');
		expect(output()).not.toContain('running at');
	});

	it('leaves the signals to an app that sets stopSignals to false', async () => {
		const { child, exited, output } = await start('own');

		child.kill('SIGTERM');

		expect(await exited).toBe(7);
		expect(output()).not.toContain('Received SIGTERM');
		expect(output()).not.toContain('database closed');
	});
});
