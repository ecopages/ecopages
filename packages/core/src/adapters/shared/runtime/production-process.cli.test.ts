import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { Agent, get, type IncomingMessage } from 'node:http';
import { createServer, type AddressInfo } from 'node:net';
import { path } from '@ecopages/file-system/path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

const repoRoot = path.fromFileUrl(new URL('../../../../../../', import.meta.url));
const cliPath = path.join(repoRoot, 'packages/ecopages/bin/cli.js');

const APP_SOURCE = `
import { createApp } from '@ecopages/core/create-app';
import { readNote } from './src/lib/note.ts';
if (process.env.TEST_HOLD_OPEN) setInterval(() => {}, 1000);
const app = await createApp({ serverOptions: { hostname: 'localhost', port: Number(process.env.TEST_PORT) } });
app.get('/api/note', async (ctx) => ctx.response.text(readNote()));
await app.start();
`;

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

function launch(command: 'build' | 'start', runtime: 'node' | 'bun', env: Record<string, string>) {
	const child = spawn(process.execPath, [cliPath, command, '--runtime', runtime], {
		cwd: appDir,
		env: { ...process.env, VITEST: '', NODE_ENV: 'production', ...env },
		detached: true,
		stdio: ['ignore', 'pipe', 'pipe'],
	});
	running.add(child);
	let output = '';
	for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => (output += String(chunk)));
	const exited = once(child, 'exit').then(([code, signal]) => {
		running.delete(child);
		return (code ?? signal) as number | string;
	});
	return {
		child,
		exited,
		output: () => output,
		async printed(text: string) {
			await expect.poll(() => output, { timeout: 60_000, interval: 25 }).toContain(text);
		},
	};
}

async function start(runtime: 'node' | 'bun' = 'node', env: Record<string, string> = {}) {
	const port = await freePort();
	const origin = `http://localhost:${port}`;
	const server = launch('start', runtime, { TEST_PORT: String(port), ECOPAGES_BASE_URL: origin, ...env });
	await server.printed('running at');
	return { ...server, origin };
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

beforeAll(() => {
	appDir = path.fromNative(mkdtempSync(path.join(repoRoot, '.production-process-')));
	symlinkSync(path.join(repoRoot, 'node_modules/.pnpm/node_modules'), path.join(appDir, 'node_modules'), 'junction');
	const files: Record<string, string> = {
		'eco.config.ts':
			"import { defineConfig } from '@ecopages/core/config';\nimport { ecopagesJsxPlugin } from '@ecopages/ecopages-jsx';\nexport default defineConfig({ integrations: [ecopagesJsxPlugin()], build: { standalone: false } });\n",
		'app.ts': APP_SOURCE,
		'src/lib/note.ts':
			"import { readFileSync } from 'node:fs';\nexport const readNote = () => readFileSync(new URL('../assets/note.txt', import.meta.url), 'utf8');\n",
		'src/assets/note.txt': 'the note',
		'src/pages/index.tsx':
			"import { eco } from '@ecopages/core';\nexport default eco.page({ render: () => '<main>home</main>' });\n",
		'src/includes/html.tsx':
			"import type { HtmlTemplateProps } from '@ecopages/core';\nimport { eco } from '@ecopages/core';\nexport default eco.html({ render: ({ children }: HtmlTemplateProps) => `<html><body>${children}</body></html>` });\n",
	};
	for (const [name, content] of Object.entries(files)) {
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
	for (const child of running) {
		if (child.pid !== undefined) process.kill(-child.pid, 'SIGKILL');
	}
	running.clear();
});

afterAll(() => {
	if (appDir) rmSync(appDir, { recursive: true, force: true });
});

it('serves a file a module names beside its source', { timeout: 60_000 }, async () => {
	const { origin } = await start();

	expect(await bodyOf(`${origin}/api/note`)).toBe('the note');
});

it('says what keeps the process of a finished build open', { timeout: 90_000 }, async () => {
	const build = launch('build', 'node', { TEST_PORT: '0', TEST_HOLD_OPEN: '1' });

	await build.printed('The build is finished, but its process does not end: 1 Timeout is still open.');

	expect(build.child.exitCode).toBeNull();
});
