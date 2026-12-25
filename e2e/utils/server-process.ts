import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { readServedOrigin } from '../../packages/core/__fixtures__/served-origin.ts';

/** How long a readiness wait polls before it fails, unless the caller gives its own deadline. */
const DEFAULT_READY_TIMEOUT_MS = 60_000;
const POLL_INTERVAL_MS = 200;
/** How long a readiness request may wait for its response headers before it counts as not ready yet. */
const PROBE_TIMEOUT_MS = 2_000;
/** How long an ended child gets to flush its output into the error that reports the exit. */
const EXIT_FLUSH_MS = 1_000;

/**
 * The environment of a server that listens on 127.0.0.1, on a port the OS gives it as it binds, so no other process can
 * take the port first. {@link waitForServedOrigin} returns the origin.
 */
export const anyPortEnv = {
	ECOPAGES_HOSTNAME: '127.0.0.1',
	ECOPAGES_PORT: '0',
	ECOPAGES_BASE_URL: 'http://127.0.0.1',
} as const;

/**
 * The ports {@link reservePort} picks from.
 *
 * @remarks
 * They lie below the ports the OS gives to outgoing connections and to listeners on port 0 (from 32768 on Linux, from
 * 49152 on macOS and Windows), so no connection of another process takes one between the check and the bind.
 */
const RESERVED_PORTS = { first: 20_000, end: 32_000 } as const;
/** How many of {@link RESERVED_PORTS} belong to one test worker. */
const PORTS_PER_WORKER = 200;

let nextPortOffset = Math.floor(Math.random() * PORTS_PER_WORKER);

/** The first port of this worker's block, by the number Playwright or Vitest gives each worker that runs at once. */
function firstPortOfWorker(): number {
	const worker = Number(process.env.TEST_PARALLEL_INDEX ?? process.env.VITEST_POOL_ID ?? 0);
	const blocks = (RESERVED_PORTS.end - RESERVED_PORTS.first) / PORTS_PER_WORKER;
	return RESERVED_PORTS.first + (worker % blocks) * PORTS_PER_WORKER;
}

/** Whether a server can listen on `port` of `address`; a host without that address has nothing that takes it. */
function canListen(port: number, address: string): Promise<boolean> {
	return new Promise((resolve, reject) => {
		const probe = createServer();
		probe.once('error', (error: NodeJS.ErrnoException) => {
			if (error.code === 'EADDRINUSE' || error.code === 'EACCES') resolve(false);
			else if (error.code === 'EADDRNOTAVAIL' || error.code === 'EAFNOSUPPORT') resolve(true);
			else reject(error);
		});
		probe.listen({ port, host: address, ipv6Only: true }, () => probe.close(() => resolve(true)));
	});
}

/**
 * Whether `port` is free on both loopback addresses.
 *
 * @remarks
 * A server on `localhost` binds whichever of the two the host name resolves to first.
 */
export async function isPortFree(port: number): Promise<boolean> {
	return (await canListen(port, '127.0.0.1')) && (await canListen(port, '::1'));
}

/**
 * Returns a port that was free on `127.0.0.1` and `::1` a moment ago, for a server whose port must be known before it
 * starts, such as `ecopages dev`, which restarts on the same port. Any other server takes {@link anyPortEnv}.
 *
 * @remarks
 * Workers of one run pick from separate blocks, and a worker gets each port of its block once before any of them again.
 * Another process can still take the port before the server binds it. The server then exits, but until it does the other
 * process answers, so wait with {@link waitForServedOrigin} before the first request.
 */
export async function reservePort(): Promise<number> {
	const first = firstPortOfWorker();
	for (let attempt = 0; attempt < PORTS_PER_WORKER; attempt += 1) {
		const port = first + nextPortOffset;
		nextPortOffset = (nextPortOffset + 1) % PORTS_PER_WORKER;
		if (await isPortFree(port)) return port;
	}
	throw new Error(`No port from ${first} to ${first + PORTS_PER_WORKER - 1} is free.`);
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

/** What `ecopages dev` logs when the server it runs failed; it then stays alive and waits for a file change. */
const FAILED_DEV_START = /The development server exited with code \d+/u;

/**
 * Waits until the server logs the origin it listens on, and returns that origin.
 *
 * @throws When `server` ends first, `ecopages dev` reports a failed start, or the deadline passes, with the server's
 * output.
 */
export function waitForServedOrigin(server: ServerProcess, options?: WaitOptions): Promise<string> {
	return waitUntil(
		server,
		'the server to log its origin',
		async () => {
			const origin = readServedOrigin(server.output());
			if (origin !== undefined || !FAILED_DEV_START.test(server.output())) return origin;
			await Promise.race([server.ended, sleep(EXIT_FLUSH_MS)]);
			throw new Error(`The development server failed to start.\n${server.output()}`);
		},
		options,
	);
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
 * Any process that listens on the port of `url` can answer, so `url` comes from {@link waitForServedOrigin}, or `ready`
 * accepts only what this server answers.
 *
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
