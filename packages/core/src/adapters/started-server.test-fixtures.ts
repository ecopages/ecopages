import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { stripVTControlCharacters } from 'node:util';
import { vi } from 'vitest';

/** The whole ready line, its line break included, since output arrives in chunks that can split the port. */
const READY_LINE = /(?:Bun|Node) server running at (https?:\/\/\S+)\s/u;

export interface StartedServer {
	/** The origin the server logged once it listened. */
	origin: string;
	/** What the server printed so far. */
	output: () => string;
}

/**
 * Runs `command` with `args` until `use` settles, on a port the system gives the server (`ECOPAGES_PORT=0`).
 *
 * @remarks
 * A port the test looked up first can be taken by another process before the server binds it, and the test would then
 * read that process's answers. The server therefore picks the port as it binds, and the test takes it from the ready line.
 *
 * @throws With the server's output when it exits, or does not listen within the deadline.
 */
export async function withStartedServer<T>(
	command: string,
	args: readonly string[],
	{ cwd, env }: { cwd: string; env: NodeJS.ProcessEnv },
	use: (server: StartedServer) => Promise<T>,
): Promise<T> {
	const server = spawn(command, args, { cwd, env: { ...env, ECOPAGES_PORT: '0' } });
	let output = '';
	server.stdout.on('data', (chunk) => (output += chunk));
	server.stderr.on('data', (chunk) => (output += chunk));
	const readOrigin = () => READY_LINE.exec(stripVTControlCharacters(output))?.[1];
	try {
		await vi
			.waitUntil(() => readOrigin() !== undefined || server.exitCode !== null || server.signalCode !== null, {
				timeout: 30_000,
				interval: 50,
			})
			.catch(() => undefined);
		const origin = readOrigin();
		if (origin === undefined) throw new Error(`${args.join(' ')} did not start:\n${output}`);
		return await use({ origin, output: () => output });
	} finally {
		await stopServer(server);
	}
}

/**
 * Stops `server` with the processes it started, and waits until it exited.
 *
 * @remarks
 * On Windows `kill()` ends only the process itself, so the server `ecopages start` launched would keep running in the
 * fixture's folder, and keep it from being removed: `taskkill /T` ends the tree.
 */
async function stopServer(server: ChildProcess): Promise<void> {
	if (server.exitCode !== null || server.signalCode !== null) return;
	const exited = new Promise((resolve) => server.once('exit', resolve));
	if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(server.pid), '/T', '/F']);
	else server.kill();
	await exited;
}
