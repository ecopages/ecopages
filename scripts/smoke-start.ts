import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { readServedOrigin } from '../packages/core/__fixtures__/served-origin.ts';

const projectDir = path.resolve(process.argv[2] ?? '.');
const readyTimeoutMs = 120_000;
const ecopages = process.platform === 'win32' ? 'ecopages.cmd' : 'ecopages';
const bin = path.join(projectDir, 'node_modules', '.bin', ecopages);
const shell = process.platform === 'win32';

/**
 * Production smoke for a fixture app: `ecopages build`, then `ecopages start` under Node, then a 200 check on `/`.
 *
 * @remarks
 * Written in Node so the same script runs on Linux, macOS and Windows. The server picks its port as it binds, and the
 * script requests the origin it logs, so no other process can answer in its place. The server is stopped through
 * `taskkill /T` on Windows because `child.kill` would leave the CLI supervisor's child running.
 */
const build = spawnSync(bin, ['build'], { cwd: projectDir, stdio: 'inherit', shell });
if (build.status !== 0) throw new Error(`ecopages build exited with ${build.status}`);

let output = '';
const child = spawn(bin, ['start'], {
	cwd: projectDir,
	env: { ...process.env, ECOPAGES_PORT: '0' },
	stdio: ['ignore', 'pipe', 'pipe'],
	shell,
	detached: !shell,
});
child.stdout.on('data', (chunk) => (output += chunk));
child.stderr.on('data', (chunk) => (output += chunk));

function stop(): void {
	if (child.pid === undefined || child.exitCode !== null) return;
	if (shell) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']);
	else
		try {
			process.kill(-child.pid, 'SIGKILL');
		} catch {}
}

try {
	const deadline = Date.now() + readyTimeoutMs;
	let response: Response | undefined;
	while (Date.now() < deadline) {
		if (child.exitCode !== null) throw new Error(`start exited with ${child.exitCode} before serving\n${output}`);
		const origin = readServedOrigin(output);
		response = origin ? await fetch(`${origin}/`).catch(() => undefined) : undefined;
		if (response) break;
		await new Promise((resolve) => setTimeout(resolve, 500));
	}
	if (!response) throw new Error(`start did not serve / within ${readyTimeoutMs / 1000}s\n${output}`);
	if (response.status !== 200) throw new Error(`GET / returned ${response.status}\n${output}`);
	console.log(`PASS GET / returned 200 on ${response.url}`);
} catch (error) {
	console.error(error instanceof Error ? error.message : error);
	process.exitCode = 1;
} finally {
	stop();
}
