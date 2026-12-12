import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import { once } from 'node:events';
import { createServer, type AddressInfo } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';

/** How long a readiness wait polls before it fails, unless the caller gives its own deadline. */
const DEFAULT_READY_TIMEOUT_MS = 60_000;
const POLL_INTERVAL_MS = 200;
/** How long a readiness request may wait for its response headers before it counts as not ready yet. */
const PROBE_TIMEOUT_MS = 2_000;
/** How long an ended child gets to flush its output into the error that reports the exit. */
const EXIT_FLUSH_MS = 1_000;

/**
 * Returns a port on 127.0.0.1 that was free a moment ago.
 *
 * @remarks
 * The OS picks the port and the probe releases it before the server binds it, so another process could take it in
 * between; the server then fails to start, and the readiness wait reports that exit with the server's output.
 */
export async function reservePort(): Promise<number> {
	const probe = createServer();
	await new Promise<void>((resolve, reject) => {
		probe.once('error', reject);
		probe.listen(0, '127.0.0.1', resolve);
	});
	const { port } = probe.address() as AddressInfo;
	await new Promise<void>((resolve) => probe.close(() => resolve()));
	return port;
}

/** A spawned server process and everything it printed so far. */
export type ServerProcess = {
	child: ChildProcess;
	/** The child's stdout and stderr, interleaved as they arrived, and the error that kept it from starting. */
	output(): string;
	/** Settles once the child exited or failed to start. */
	ended: Promise<void>;
	/** Whether the child exited or failed to start. */
	hasEnded(): boolean;
};

/** Spawns `command` with piped stdout and stderr, both collected into {@link ServerProcess.output}. */
export function spawnServer(
	command: string,
	args: readonly string[],
	options: Omit<SpawnOptions, 'stdio'> = {},
): ServerProcess {
	const child = spawn(command, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
	let output = '';
	let hasEnded = false;
	const collect = (chunk: Buffer) => {
		output += chunk.toString();
	};
	child.stdout?.on('data', collect);
	child.stderr?.on('data', collect);
	const ended = new Promise<void>((resolve) => {
		child.once('exit', () => {
			hasEnded = true;
			resolve();
		});
		child.once('error', (error) => {
			output += `${error.stack ?? error.message}\n`;
			hasEnded = true;
			resolve();
		});
	});
	return { child, output: () => output, ended, hasEnded: () => hasEnded };
}

export type WaitOptions = {
	/** Milliseconds before the wait fails; 60 seconds by default. */
	timeoutMs?: number;
};

/**
 * Polls `check` until it returns a value other than `undefined`, and returns that value.
 *
 * @param description - What the wait is for, such as `ecopages dev to answer /llms.txt`, named in its errors.
 * @throws When `server` ends first, or the deadline passes, with the server's output.
 * @remarks
 * `check` runs once more after the server ended, so a condition the server met before it ended still counts. An exit
 * is noticed as it happens, not at the next poll.
 */
export async function waitUntil<T>(
	server: ServerProcess,
	description: string,
	check: () => Promise<T | undefined> | T | undefined,
	{ timeoutMs = DEFAULT_READY_TIMEOUT_MS }: WaitOptions = {},
): Promise<T> {
	const { child } = server;
	const deadline = Date.now() + timeoutMs;
	for (;;) {
		const ended = server.hasEnded();
		const value = await check();
		if (value !== undefined) return value;
		if (ended) {
			await Promise.race([once(child, 'close').catch(() => undefined), sleep(EXIT_FLUSH_MS)]);
			throw new Error(
				`The server exited (${child.signalCode ?? child.exitCode}) while waiting for ${description}.\n${server.output()}`,
			);
		}
		if (Date.now() >= deadline) {
			throw new Error(`Timed out after ${timeoutMs} ms waiting for ${description}.\n${server.output()}`);
		}
		await Promise.race([server.ended, sleep(POLL_INTERVAL_MS)]);
	}
}

export type WaitForResponseOptions = WaitOptions & {
	/** Whether a response means the server is ready; any response by default. */
	ready?: (response: Response) => boolean;
	init?: RequestInit;
};

/**
 * Requests `url` until the server answers with a response `ready` accepts, and returns that response.
 *
 * @throws When `server` ends first, or the deadline passes, with the server's output.
 * @remarks
 * A request that cannot connect, or whose headers take longer than two seconds, counts as not ready yet; the limit
 * ends once the headers arrive, so the returned body can be read at any time. A response `ready` rejects has its
 * body discarded.
 */
export function waitForResponse(
	server: ServerProcess,
	url: string,
	{ ready = () => true, init, ...options }: WaitForResponseOptions = {},
): Promise<Response> {
	return waitUntil(
		server,
		`a ready answer from ${url}`,
		async () => {
			const controller = new AbortController();
			const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
			const response = await fetch(url, { ...init, signal: controller.signal })
				.catch(() => undefined)
				.finally(() => clearTimeout(timer));
			if (!response) return undefined;
			if (ready(response)) return response;
			await response.body?.cancel();
			return undefined;
		},
		options,
	);
}

/** Whether a response answered 200, the usual readiness condition of a page or a file. */
export const isOk = (response: Response): boolean => response.status === 200;
