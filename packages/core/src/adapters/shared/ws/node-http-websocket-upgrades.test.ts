import { spawn, spawnSync } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server as NodeHttpServer } from 'node:http';
import { connect as connectTcp, type AddressInfo, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { WebSocket } from 'npm-ws';
import { HttpError } from '../../../errors/http-error.ts';
import { appLogger } from '../../../global/app-logger.ts';
import { parseSearchParams } from '../../../router/server/parse-search-params.ts';
import type { EcopagesSocket, EcopagesWebSocketHandler } from '../../../types/contracts.ts';
import { createHostPolicy } from '../http/host-policy.ts';
import { anyHostPolicy } from '../../node/host-policy.fixture.ts';
import { attachNodeHttpWebSocketUpgrades } from './node-http-websocket-upgrades.ts';
import { HEARTBEAT_INTERVAL_MS, HEARTBEAT_JUDGED_BYTES } from './websocket-heartbeat.ts';
import { HELD_MESSAGES_LIMIT, OUTGOING_BUFFER_LIMIT_BYTES } from './websocket-lifecycle.ts';

const handshake = {
	upgrade: 'websocket',
	'sec-websocket-version': '13',
	'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
};

function emitUpgrade(server: EventEmitter, url: string) {
	const socket = { on: vi.fn(), once: vi.fn(), off: vi.fn(), destroy: vi.fn(), end: vi.fn() };
	server.emit('upgrade', { url, headers: { host: 'localhost:3000' } }, socket, Buffer.alloc(0));
	return socket;
}

describe('attachNodeHttpWebSocketUpgrades', () => {
	const hmrPreflight = (req: { url?: string }) => req.url === '/_hmr';

	function attach(websocketHandlers = new Map<string, EcopagesWebSocketHandler>()) {
		const server = new EventEmitter();
		attachNodeHttpWebSocketUpgrades(server as unknown as NodeHttpServer, {
			runtimeOrigin: 'http://localhost:3000',
			hostPolicy: anyHostPolicy,
			basePath: '',
			websocketHandlers,
			preflight: hmrPreflight,
		});
		return server;
	}

	it('destroys unmatched upgrades and leaves the HMR path to the preflight', () => {
		const server = attach();

		expect(emitUpgrade(server, '/other').destroy).toHaveBeenCalledOnce();
		expect(emitUpgrade(server, '/_hmr').destroy).not.toHaveBeenCalled();
	});

	it('answers a malformed encoded path with HTTP 400', () => {
		const server = attach(new Map([['/ws/:room', { onConnect: () => {} }]]));
		const socket = emitUpgrade(server, '/ws/%E0%A4%A');

		expect(socket.end).toHaveBeenCalledWith(
			'HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n',
		);
		expect(socket.destroy).not.toHaveBeenCalled();
	});
});

describe('attachNodeHttpWebSocketUpgrades request origin', () => {
	function upgradeUrl(trustProxy?: boolean | { host?: boolean; proto?: boolean }) {
		let url: string | undefined;
		const handler: EcopagesWebSocketHandler = {
			context: ({ request }) => {
				url = request.url;
				throw new Error('refuse after reading the URL');
			},
		};
		const server = new EventEmitter();
		attachNodeHttpWebSocketUpgrades(server as unknown as NodeHttpServer, {
			runtimeOrigin: 'http://127.0.0.1:3000',
			trustProxy,
			hostPolicy: anyHostPolicy,
			basePath: '',
			websocketHandlers: new Map([['/ws/:room', handler]]),
		});
		const socket = { on: vi.fn(), once: vi.fn(), off: vi.fn(), destroy: vi.fn(), end: vi.fn(), write: vi.fn() };
		server.emit(
			'upgrade',
			{
				url: '/ws/lobby',
				method: 'GET',
				headers: {
					...handshake,
					host: 'app.internal',
					'x-forwarded-host': 'shop.example',
					'x-forwarded-proto': 'https',
				},
			},
			socket,
			Buffer.alloc(0),
		);
		return vi.waitFor(() => {
			if (!url) throw new Error('context() has not run');
			return url;
		});
	}

	it('gives context() the Host the visitor used, and the forwarded headers only when trusted', async () => {
		expect(await upgradeUrl()).toBe('http://app.internal/ws/lobby');
		expect(await upgradeUrl(true)).toBe('https://shop.example/ws/lobby');
		expect(await upgradeUrl({ proto: true })).toBe('https://app.internal/ws/lobby');
	});
});

describe('attachNodeHttpWebSocketUpgrades host policy', () => {
	const hostPolicy = createHostPolicy({
		allowedHosts: ['shop.example'],
		baseUrl: 'https://shop.example',
		development: false,
	});

	function upgrade(headers: Record<string, string>, options: { trustProxy?: boolean; url?: string } = {}) {
		const preflight = vi.fn().mockReturnValue(false);
		const context = vi.fn().mockRejectedValue(new Error('refuse after the policy'));
		const server = new EventEmitter();
		attachNodeHttpWebSocketUpgrades(server as unknown as NodeHttpServer, {
			runtimeOrigin: 'http://127.0.0.1:3000',
			trustProxy: options.trustProxy,
			hostPolicy,
			basePath: '',
			websocketHandlers: new Map([['/ws/:room', { context }]]),
			preflight,
		});
		const socket = { on: vi.fn(), once: vi.fn(), off: vi.fn(), destroy: vi.fn(), end: vi.fn(), write: vi.fn() };
		server.emit(
			'upgrade',
			{ url: options.url ?? '/ws/lobby', method: 'GET', headers: { ...handshake, ...headers } },
			socket,
			Buffer.alloc(0),
		);
		return { socket, context, preflight };
	}

	const refusal = 'HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n';

	it('refuses an upgrade for a host the app does not serve, before the preflight and context()', () => {
		const { socket, context, preflight } = upgrade({ host: 'evil.example' });

		expect(socket.end).toHaveBeenCalledWith(refusal);
		expect(preflight).not.toHaveBeenCalled();
		expect(context).not.toHaveBeenCalled();
	});

	it('refuses an upgrade without a usable Host', () => {
		expect(upgrade({}).socket.end).toHaveBeenCalledWith(refusal);
		expect(upgrade({ host: 'shop.example/x' }).socket.end).toHaveBeenCalledWith(refusal);
	});

	it('passes an allowed host on to the preflight and context()', async () => {
		const { socket, context, preflight } = upgrade({ host: 'shop.example:8080' });

		expect(preflight).toHaveBeenCalledOnce();
		await vi.waitFor(() => expect(context).toHaveBeenCalledOnce());
		expect(socket.end).not.toHaveBeenCalledWith(refusal);
	});

	it('checks a forwarded host only when the proxy is trusted', () => {
		const headers = { host: 'shop.example', 'x-forwarded-host': 'evil.example' };

		expect(upgrade(headers).socket.end).not.toHaveBeenCalledWith(refusal);
		expect(upgrade(headers, { trustProxy: true }).socket.end).toHaveBeenCalledWith(refusal);
	});

	const forbidden = 'HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n';

	it('refuses an upgrade from a page of another site with 403, before the preflight and context()', () => {
		for (const origin of ['http://evil.example', 'null', 'https://shop.example', 'http://shop.example:8080']) {
			const { socket, context, preflight } = upgrade({ host: 'shop.example', origin });

			expect(socket.end).toHaveBeenCalledWith(forbidden);
			expect(preflight).not.toHaveBeenCalled();
			expect(context).not.toHaveBeenCalled();
		}
	});

	it('refuses a cross-site page the HMR socket as well as the app sockets, since the preflight comes after the check', () => {
		const hmr = upgrade({ host: 'shop.example', origin: 'http://evil.example' }, { url: '/_hmr' });

		expect(hmr.socket.end).toHaveBeenCalledWith(forbidden);
		expect(hmr.preflight).not.toHaveBeenCalled();
	});

	it('lets a page of the checked origin and a client without Origin go on', async () => {
		const page = upgrade({ host: 'shop.example', origin: 'http://shop.example', 'sec-fetch-site': 'cross-site' });
		const client = upgrade({ host: 'shop.example' });

		expect(page.socket.end).not.toHaveBeenCalledWith(forbidden);
		expect(client.socket.end).not.toHaveBeenCalledWith(forbidden);
		expect(page.preflight).toHaveBeenCalledOnce();
		expect(client.preflight).toHaveBeenCalledOnce();
		await vi.waitFor(() => expect(client.context).toHaveBeenCalledOnce());
	});

	it('compares Origin with the forwarded origin only when the proxy is trusted', () => {
		const headers = {
			host: 'internal',
			'x-forwarded-host': 'shop.example',
			'x-forwarded-proto': 'https',
			origin: 'https://shop.example',
		};

		expect(upgrade(headers, { trustProxy: true }).socket.end).not.toHaveBeenCalledWith(forbidden);
		expect(upgrade({ ...headers, host: 'shop.example' }).socket.end).toHaveBeenCalledWith(forbidden);
	});

	it('does not match a route on a host named in the request target', () => {
		const { socket, context } = upgrade({ host: 'shop.example' }, { url: '//evil.example/ws/lobby' });

		expect(socket.destroy).toHaveBeenCalledOnce();
		expect(context).not.toHaveBeenCalled();
	});

	it('gives context() the checked host when the request target is an absolute URL on another host', async () => {
		const { context } = upgrade({ host: 'shop.example' }, { url: 'http://evil.example/ws/lobby' });

		await vi.waitFor(() => expect(context).toHaveBeenCalledOnce());
		expect(context.mock.calls[0]?.[0].request.url).toBe('http://shop.example/ws/lobby');
	});
});

describe('attachNodeHttpWebSocketUpgrades query parsing', () => {
	async function connectAndCaptureSearch(search: string) {
		const captured: { search?: EcopagesSocket['search'] } = {};
		const handler: EcopagesWebSocketHandler = {
			context: ({ search }) => {
				captured.search = search;
			},
		};
		const server = createServer();
		attachNodeHttpWebSocketUpgrades(server, {
			runtimeOrigin: 'http://localhost',
			hostPolicy: anyHostPolicy,
			basePath: '',
			websocketHandlers: new Map([['/ws/:room', handler]]),
		});
		await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
		const { port } = server.address() as AddressInfo;
		const client = new WebSocket(`ws://127.0.0.1:${port}/ws/lobby${search}`);

		try {
			await new Promise<void>((resolve, reject) => {
				client.once('open', resolve);
				client.once('error', reject);
			});
		} finally {
			client.close();
			await new Promise((resolve) => server.close(resolve));
		}

		return captured.search;
	}

	it('exposes a repeated query key as an array, matching HTTP handlers', async () => {
		const query = '?tag=a&tag=b&name=x';
		const expected = parseSearchParams(new URL(`http://localhost/ws/lobby${query}`).searchParams);

		const search = await connectAndCaptureSearch(query);

		expect(search).toEqual({ tag: ['a', 'b'], name: 'x' });
		expect(search).toEqual(expected);
	});
});

describe('attachNodeHttpWebSocketUpgrades under a Base Path', () => {
	async function connect(pathname: string): Promise<{ opened: boolean; params?: Record<string, string> }> {
		const captured: { params?: Record<string, string> } = {};
		const server = createServer();
		attachNodeHttpWebSocketUpgrades(server, {
			runtimeOrigin: 'http://localhost',
			hostPolicy: anyHostPolicy,
			basePath: '/sub',
			websocketHandlers: new Map([
				[
					'/ws/:room',
					{
						context: ({ params }) => {
							captured.params = params;
						},
					} satisfies EcopagesWebSocketHandler,
				],
			]),
		});
		await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
		const { port } = server.address() as AddressInfo;
		const client = new WebSocket(`ws://127.0.0.1:${port}${pathname}`);
		try {
			const opened = await new Promise<boolean>((resolve) => {
				client.once('open', () => resolve(true));
				client.once('error', () => resolve(false));
			});
			return { opened, params: captured.params };
		} finally {
			client.close();
			await new Promise((resolve) => server.close(resolve));
		}
	}

	it('matches a route on the Site Path', async () => {
		expect(await connect('/sub/ws/lobby')).toEqual({ opened: true, params: { room: 'lobby' } });
	});

	it('destroys an upgrade outside the prefix', async () => {
		expect(await connect('/ws/lobby')).toEqual({ opened: false, params: undefined });
	});
});

describe('attachNodeHttpWebSocketUpgrades context()', () => {
	async function withServer<T>(run: (url: (path: string) => string) => Promise<T>): Promise<T> {
		const handler: EcopagesWebSocketHandler<{ itemId: string }, { itemId: string }> = {
			context: ({ params }) => {
				if (params.itemId !== 'ok') {
					throw new Error('rejected');
				}
				return { itemId: params.itemId };
			},
			onConnect: (socket) => socket.send(`connected:${socket.context.itemId}`),
		};
		const server = createServer();
		attachNodeHttpWebSocketUpgrades(server, {
			runtimeOrigin: 'http://localhost',
			hostPolicy: anyHostPolicy,
			basePath: '',
			websocketHandlers: new Map([['/ws/items/:itemId', handler as EcopagesWebSocketHandler]]),
		});
		await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
		const { port } = server.address() as AddressInfo;

		try {
			return await run((path) => `ws://127.0.0.1:${port}${path}`);
		} finally {
			server.closeAllConnections();
			await new Promise((resolve) => server.close(resolve));
		}
	}

	it('refuses the upgrade with an HTTP error when context() rejects', async () => {
		const events: string[] = [];
		let status: number | undefined;

		await withServer(async (url) => {
			const client = new WebSocket(url('/ws/items/nope'));
			client.on('open', () => events.push('open'));
			client.on('unexpected-response', (_req, res) => {
				status = res.statusCode;
				res.resume();
				client.terminate();
				events.push('unexpected-response');
			});
			client.on('error', () => events.push('error'));
			await new Promise<void>((resolve) => client.once('close', () => resolve()));
		});

		expect(events).not.toContain('open');
		expect(status).toBe(403);
	});

	it('still sends the connect payload for an accepted context()', async () => {
		const message = await withServer(async (url) => {
			const client = new WebSocket(url('/ws/items/ok'));
			const received = await new Promise<string>((resolve, reject) => {
				client.once('message', (data) => resolve(data.toString()));
				client.once('error', reject);
			});
			client.close();
			return received;
		});

		expect(message).toBe('connected:ok');
	});
});

describe('attachNodeHttpWebSocketUpgrades connection hooks', () => {
	async function serve(handler: EcopagesWebSocketHandler): Promise<{ server: NodeHttpServer; port: number }> {
		const server = createServer();
		attachNodeHttpWebSocketUpgrades(server, {
			runtimeOrigin: 'http://localhost',
			hostPolicy: createHostPolicy({
				allowedHosts: ['127.0.0.1', 'localhost'],
				baseUrl: 'http://localhost',
				development: false,
			}),
			basePath: '',
			websocketHandlers: new Map([['/ws', handler]]),
		});
		await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
		onTestFinished(() => new Promise<void>((resolve) => server.close(() => resolve())));
		return { server, port: (server.address() as AddressInfo).port };
	}

	async function open(handler: EcopagesWebSocketHandler): Promise<{ client: WebSocket; received: string[] }> {
		const { port } = await serve(handler);
		const client = new WebSocket(`ws://127.0.0.1:${port}/ws`);
		onTestFinished(() => client.terminate());
		const received: string[] = [];
		client.on('message', (data) => received.push(data.toString()));
		client.on('close', (code) => received.push(`close ${code}`));
		client.on('error', () => {});
		await new Promise((resolve) => client.once('open', resolve));
		return { client, received };
	}

	type RawRequest = { method?: string; headers?: Record<string, string>; allowHalfOpen?: boolean };

	/** A TCP connection that asks for an upgrade by hand, to send what a WebSocket client cannot. */
	async function openRaw(
		handler: EcopagesWebSocketHandler,
		{ method = 'GET', headers = {}, allowHalfOpen = false }: RawRequest = {},
	): Promise<{ socket: Socket; read(): string; arrival(): Promise<unknown>; connections(): Promise<number> }> {
		const { server, port } = await serve(handler);
		let upgraded: Socket;
		server.once('upgrade', (_request, serverSocket) => (upgraded = serverSocket as Socket));
		const socket = connectTcp({ port, host: '127.0.0.1', allowHalfOpen });
		onTestFinished(() => void socket.destroy());
		let text = '';
		socket.on('data', (chunk) => (text += chunk.toString('latin1')));
		socket.on('error', () => {});
		const sent = { host: 'localhost', connection: 'Upgrade', ...handshake, ...headers };
		const lines = Object.entries(sent).map(([name, value]) => `${name}: ${value}\r\n`);
		socket.write(`${method} /ws HTTP/1.1\r\n${lines.join('')}\r\n`);
		return {
			socket,
			read: () => text,
			arrival: () => once(upgraded, 'data'),
			connections: () =>
				new Promise((resolve, reject) =>
					server.getConnections((error, count) => (error ? reject(error) : resolve(count))),
				),
		};
	}

	const textFrame = Buffer.from([0x81, 0x81, 0, 0, 0, 0, 120]);
	const invalidFrame = Buffer.from([0xff, 0xff, 0, 0, 0, 0]);
	const pingFrame = Buffer.from([0x89, 0x80, 0, 0, 0, 0]);
	const boom = () => {
		throw new Error('boom');
	};

	/** Collects the errors that reach the process, until the test ends. */
	function captureProcessErrors(): unknown[] {
		const errors: unknown[] = [];
		const capture = (error: unknown) => void errors.push(error);
		const events = ['uncaughtException', 'unhandledRejection'] as const;
		const before = events.map((event) => [event, process.listeners(event as 'uncaughtException')] as const);
		for (const event of events) {
			process.removeAllListeners(event);
			process.on(event, capture);
		}
		onTestFinished(() => {
			for (const [event, listeners] of before) {
				process.removeAllListeners(event);
				for (const listener of listeners) process.on(event, listener);
			}
		});
		return errors;
	}

	it('logs what onMessage throws and keeps the connection', async () => {
		const errors = captureProcessErrors();
		const log = vi.spyOn(appLogger, 'error').mockImplementation(() => appLogger);
		const { client, received } = await open({
			onMessage: (socket, message) => {
				if (message.kind === 'text' && message.text === 'bad') boom();
				socket.send('answer');
			},
		});

		client.send('bad');
		client.send('good');

		await vi.waitFor(() => expect(received).toEqual(['answer']));
		expect(log).toHaveBeenCalledWith('[WS:/ws] onMessage failed:', new Error('boom'));
		expect(errors).toEqual([]);
	});

	it('logs what onError and onClose throw', async () => {
		const errors = captureProcessErrors();
		const log = vi.spyOn(appLogger, 'error').mockImplementation(() => appLogger);
		const { socket, read } = await openRaw({ onError: boom, onClose: boom });
		await vi.waitFor(() => expect(read()).toContain('101'));

		socket.write(invalidFrame);

		await vi.waitFor(() => expect(log).toHaveBeenCalledWith('[WS:/ws] onClose failed:', new Error('boom')));
		expect(log).toHaveBeenCalledWith('[WS:/ws] onError failed:', new Error('boom'));
		expect(errors).toEqual([]);
	});

	it('passes on what arrives while onConnect is pending, in order', async () => {
		const ready = Promise.withResolvers<void>();
		const calls: string[] = [];
		const { client, received } = await open({
			onConnect: async () => {
				await ready.promise;
				calls.push('connected');
			},
			onMessage: (_socket, message) => void calls.push(message.kind === 'text' ? message.text : 'binary'),
			onClose: (_socket, event) => void calls.push(`closed ${event.code}`),
		});

		client.send('one');
		client.send(Buffer.from([1]));
		client.send('two');
		await new Promise((resolve) => client.ping(resolve));
		await new Promise((resolve) => client.once('pong', resolve));
		expect(calls).toEqual([]);
		ready.resolve();
		await vi.waitFor(() => expect(calls).toEqual(['connected', 'one', 'binary', 'two']));
		client.close(1000);

		await vi.waitFor(() => expect(received).toEqual(['close 1000']));
		await vi.waitFor(() => expect(calls.at(-1)).toBe('closed 1000'));
	});

	it('drops the held messages of a client that left while onConnect was pending, and still calls onClose', async () => {
		const ready = Promise.withResolvers<void>();
		const onMessage = vi.fn();
		const onClose = vi.fn();
		const { client, received } = await open({ onConnect: () => ready.promise, onMessage, onClose });

		client.send('held');
		client.close(1000);
		await vi.waitFor(() => expect(received).toEqual(['close 1000']));
		expect(onClose).not.toHaveBeenCalled();
		ready.resolve();

		await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce());
		expect(onMessage).not.toHaveBeenCalled();
	});

	it('does not count messages for a route without onMessage', async () => {
		const { client, received } = await open({ onConnect: () => new Promise(() => {}) });

		for (let index = 0; index < HELD_MESSAGES_LIMIT.count + 5; index += 1) client.send('heartbeat');
		client.ping();
		await new Promise((resolve) => client.once('pong', resolve));

		expect(received).toEqual([]);
		expect(client.readyState).toBe(WebSocket.OPEN);
	});

	it('closes a connection that sends too much while onConnect is pending with 1008', async () => {
		vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger);
		const ready = Promise.withResolvers<void>();
		const onMessage = vi.fn();
		const onClose = vi.fn();
		const { client, received } = await open({ onConnect: () => ready.promise, onMessage, onClose });

		for (let index = 0; index < HELD_MESSAGES_LIMIT.count + 5; index += 1) client.send('');
		await vi.waitFor(() => expect(received).toEqual(['close 1008']));
		ready.resolve();

		await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce());
		expect(onMessage).not.toHaveBeenCalled();
	});

	it('passes no message to onMessage once the app has called close(), one held for onConnect included', async () => {
		vi.spyOn(appLogger, 'debug').mockImplementation(() => appLogger);
		const ready = Promise.withResolvers<void>();
		const onMessage = vi.fn();
		const onError = vi.fn();
		const { socket, read } = await openRaw({
			onConnect: async (connection) => {
				await ready.promise;
				connection.close(4401);
			},
			onMessage,
			onError,
		});
		await vi.waitFor(() => expect(read()).toContain('101'));
		socket.write(Buffer.concat([textFrame, pingFrame]));
		await vi.waitFor(() => expect(read()).toContain('\x8a'));

		ready.resolve();
		await vi.waitFor(() => expect(read()).toContain('\x88'));
		socket.write(Buffer.concat([textFrame, invalidFrame]));

		await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce());
		expect(onMessage).not.toHaveBeenCalled();
	});

	it('passes no message to onMessage while a close() waits for a Blob', async () => {
		const onMessage = vi.fn((connection: EcopagesSocket) => {
			connection.send(new Blob(['blob']));
			connection.close(4000);
		});
		const { client, received } = await open({ onMessage });

		client.send('first');
		client.send('second');

		await vi.waitFor(() => expect(received).toEqual(['blob', 'close 4000']));
		expect(onMessage).toHaveBeenCalledOnce();
	});

	it('passes on no further held message once onMessage has called close()', async () => {
		const ready = Promise.withResolvers<void>();
		const onMessage = vi.fn((connection: EcopagesSocket) => connection.close(4000));
		const { client, received } = await open({ onConnect: () => ready.promise, onMessage });

		client.send('first');
		client.send('second');
		await new Promise((resolve) => client.ping(resolve));
		await new Promise((resolve) => client.once('pong', resolve));
		ready.resolve();

		await vi.waitFor(() => expect(received).toEqual(['close 4000']));
		expect(onMessage).toHaveBeenCalledOnce();
	});

	it.each([
		['whole', [17]],
		['fragmented', [9, 8]],
	])('tells onClose 1009 when the limit ended the connection, for a %s message', async (_name, fragments) => {
		vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger);
		const onClose = vi.fn();
		const { client, received } = await open({ maxMessageSize: 16, onMessage: () => {}, onClose });

		fragments.forEach((size, index) => client.send(new Uint8Array(size), { fin: index === fragments.length - 1 }));

		await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce());
		expect(onClose.mock.calls[0][1]).toEqual({ code: 1009, reason: '', wasClean: false });
		expect(received).toEqual(['close 1009']);
	});

	it('does not tell onClose 1009 when the app had already called close()', async () => {
		const onClose = vi.fn();
		const warn = vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger);
		warn.mockClear();
		const { client } = await open({ maxMessageSize: 16, onMessage: (socket) => socket.close(4000), onClose });

		client.send('bye');
		client.send(new Uint8Array(17));

		await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce());
		expect(onClose.mock.calls[0][1].code).toBe(1006);
		expect(warn).not.toHaveBeenCalled();
	});

	it.each([
		['a message over its limit', 16, 17, () => Promise.resolve(), 'sent a message over 16 bytes'],
		[
			'too much before onConnect finished',
			HELD_MESSAGES_LIMIT.bytes,
			0,
			() => new Promise<void>(() => {}),
			'sent too much before onConnect finished: more than 1000 messages or 1048576 bytes',
		],
	])('warns once per route about %s, however many clients do it', async (_name, limit, size, onConnect, text) => {
		const warn = vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger);
		warn.mockClear();
		const onClose = vi.fn();
		const handler: EcopagesWebSocketHandler = { maxMessageSize: limit, onConnect, onMessage: () => {}, onClose };
		const server = createServer();
		const routes = ['/ws', '/other'];
		attachNodeHttpWebSocketUpgrades(server, {
			runtimeOrigin: 'http://localhost',
			hostPolicy: anyHostPolicy,
			basePath: '',
			websocketHandlers: new Map(routes.map((route) => [route, handler])),
		});
		await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
		onTestFinished(() => new Promise<void>((resolve) => server.close(() => resolve())));
		const { port } = server.address() as AddressInfo;

		for (const route of [...routes, ...routes, ...routes]) {
			const client = new WebSocket(`ws://127.0.0.1:${port}${route}`);
			onTestFinished(() => client.terminate());
			await once(client, 'open');
			const closed = once(client, 'close');
			const count = size ? 1 : HELD_MESSAGES_LIMIT.count + 1;
			for (let index = 0; index < count; index += 1) client.send(new Uint8Array(size));
			await closed;
		}

		const warnings = warn.mock.calls.map(([message]) => String(message));
		expect(warnings).toHaveLength(2);
		for (const [index, route] of routes.entries()) {
			expect(warnings[index]).toContain(`[WS:${route}]`);
			expect(warnings[index]).toContain(text);
			expect(warnings[index]).toContain('Logged once per route.');
		}
	});

	it('tells onClose 1009 for a frame that declares more than 2^53-1 bytes, and warns', async () => {
		const warn = vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger);
		warn.mockClear();
		const onClose = vi.fn();
		const { socket, read } = await openRaw({ onMessage: () => {}, onClose });
		await vi.waitFor(() => expect(read()).toContain('101'));

		socket.write(Buffer.from([0x82, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0, 0, 0, 0]));
		await vi.waitFor(() => expect(read()).toContain('\x88'));
		socket.end();

		await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce());
		expect(onClose.mock.calls[0][1].code).toBe(1009);
		expect(warn).toHaveBeenCalledOnce();
	});

	it('passes on no held message once a later one is over the limit, while the client has not left', async () => {
		vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger);
		const ready = Promise.withResolvers<void>();
		const onMessage = vi.fn();
		const onError = vi.fn();
		const { socket, read } = await openRaw(
			{ maxMessageSize: 16, onConnect: () => ready.promise, onMessage, onError },
			{ allowHalfOpen: true },
		);
		await vi.waitFor(() => expect(read()).toContain('101'));
		const tooLarge = Buffer.concat([Buffer.from([0x82, 0x91, 0, 0, 0, 0]), Buffer.alloc(17)]);

		socket.write(Buffer.concat([textFrame, tooLarge]));
		await vi.waitFor(() => expect(read()).toContain('\x88'));
		ready.resolve();

		await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce());
		expect(onMessage).not.toHaveBeenCalled();
	});

	it('warns once per route about clients that do not read, however many there are', async () => {
		const warn = vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger);
		warn.mockClear();
		const onClose = vi.fn();
		const large = new Uint8Array(OUTGOING_BUFFER_LIMIT_BYTES + 1);
		const { port } = await serve({
			/* Windows takes a first send of any size off the server at once, so more than one has to wait. */
			onConnect: (socket) => {
				for (let index = 0; index < 4; index += 1) socket.send(large);
			},
			onClose,
		});

		for (let visitor = 0; visitor < 3; visitor += 1) {
			const client = new WebSocket(`ws://127.0.0.1:${port}/ws`);
			onTestFinished(() => client.terminate());
			client.on('error', () => {});
			await once(client, 'close');
		}

		await vi.waitFor(() => expect(onClose).toHaveBeenCalledTimes(3));
		expect(warn).toHaveBeenCalledOnce();
		expect(warn.mock.calls[0][0]).toContain('[WS:/ws] ended a connection whose client does not read');
	});

	it('sends a string as a text message, an empty one included', async () => {
		const { port } = await serve({
			onConnect: (socket) => {
				socket.send('');
				socket.send('héllo 中');
				socket.send(new Uint8Array([1]));
			},
		});
		const client = new WebSocket(`ws://127.0.0.1:${port}/ws`);
		onTestFinished(() => client.terminate());
		const received: [string, boolean][] = [];
		client.on('message', (data, isBinary) => received.push([data.toString(), isBinary]));

		await vi.waitFor(() => expect(received).toHaveLength(3));
		expect(received).toEqual([
			['', false],
			['héllo 中', false],
			['\x01', true],
		]);
	});

	it('counts the UTF-8 bytes of waiting text toward the outgoing limit', async () => {
		const warn = vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger);
		warn.mockClear();
		const text = '中'.repeat(256 * 1024);
		let sends = 0;
		const { port } = await serve({
			onConnect: (socket) => {
				while (warn.mock.calls.length === 0 && sends < 200) {
					socket.send(text);
					sends += 1;
				}
			},
		});
		const client = new WebSocket(`ws://127.0.0.1:${port}/ws`);
		onTestFinished(() => client.terminate());
		client.on('error', () => {});
		await once(client, 'close');

		expect(sends * Buffer.byteLength(text)).toBeLessThan(OUTGOING_BUFFER_LIMIT_BYTES * 1.5);
	});

	it.each([
		['1 MiB under a smaller message limit', 16 * 1024, HELD_MESSAGES_LIMIT.bytes],
		['a larger message limit of its route', HELD_MESSAGES_LIMIT.bytes * 2, HELD_MESSAGES_LIMIT.bytes * 2],
	])('holds up to %s while onConnect is pending', async (_name, maxMessageSize, held) => {
		vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger);
		const size = Math.min(maxMessageSize, held / 4);
		const hold = async (count: number) => {
			const ready = Promise.withResolvers<void>();
			const onMessage = vi.fn();
			const { client, received } = await open({ maxMessageSize, onConnect: () => ready.promise, onMessage });
			for (let index = 0; index < count; index += 1) client.send(new Uint8Array(size));
			client.ping();
			await Promise.race([once(client, 'pong'), once(client, 'close')]);
			ready.resolve();
			return { received, onMessage };
		};

		const within = await hold(held / size);
		await vi.waitFor(() => expect(within.onMessage).toHaveBeenCalledTimes(held / size));
		const past = await hold(held / size + 1);

		await vi.waitFor(() => expect(past.received).toEqual(['close 1008']));
		expect(past.onMessage).not.toHaveBeenCalled();
	});

	it('holds one message of the size of the route limit', async () => {
		const ready = Promise.withResolvers<void>();
		const onMessage = vi.fn();
		const { client } = await open({
			maxMessageSize: HELD_MESSAGES_LIMIT.bytes * 2,
			onConnect: () => ready.promise,
			onMessage,
		});

		client.send(new Uint8Array(HELD_MESSAGES_LIMIT.bytes * 2));
		client.ping();
		await once(client, 'pong');
		ready.resolve();

		await vi.waitFor(() => expect(onMessage).toHaveBeenCalledOnce());
	});

	it('answers 500 when the upgrade cannot be handled', async () => {
		vi.spyOn(appLogger, 'error').mockImplementation(() => appLogger);
		const server = new EventEmitter();
		attachNodeHttpWebSocketUpgrades(server as unknown as NodeHttpServer, {
			runtimeOrigin: 'http://localhost',
			hostPolicy: anyHostPolicy,
			basePath: '',
			websocketHandlers: new Map(),
			preflight: boom,
		});

		const socket = { on: vi.fn(), once: vi.fn(), destroy: vi.fn(), end: vi.fn() };
		server.emit('upgrade', { url: '/ws', headers: { host: 'localhost' } }, socket, Buffer.alloc(0));

		expect(socket.end).toHaveBeenCalledWith(expect.stringMatching(/^HTTP\/1\.1 500 /));
	});

	it('destroys the socket when its refusal cannot be written', async () => {
		vi.spyOn(appLogger, 'error').mockImplementation(() => appLogger);
		vi.spyOn(appLogger, 'debug').mockImplementation(() => appLogger);
		const server = new EventEmitter();
		attachNodeHttpWebSocketUpgrades(server as unknown as NodeHttpServer, {
			runtimeOrigin: 'http://localhost',
			hostPolicy: anyHostPolicy,
			basePath: '',
			websocketHandlers: new Map([['/ws', { context: boom }]]),
		});
		const socket = { on: vi.fn(), once: vi.fn(), off: vi.fn(), destroy: vi.fn(), end: vi.fn(boom) };

		server.emit(
			'upgrade',
			{ url: '/ws', method: 'GET', headers: { ...handshake, host: 'localhost' } },
			socket,
			Buffer.alloc(0),
		);

		await vi.waitFor(() => expect(socket.destroy).toHaveBeenCalledOnce());
	});

	it('terminates a connection that answers no ping and runs its onClose, and keeps one that answers', async () => {
		vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
		onTestFinished(() => void vi.useRealTimers());
		const onClose = vi.fn();
		const { server, port } = await serve({ onClose });
		const connect = async (autoPong: boolean) => {
			const client = new WebSocket(`ws://127.0.0.1:${port}/ws`, { autoPong });
			onTestFinished(() => client.terminate());
			await once(client, 'open');
			return client;
		};
		const silent = await connect(false);
		const answering = await connect(true);
		const pinged = Promise.all([once(silent, 'ping'), once(answering, 'ping')]);
		const closed = once(silent, 'close');

		vi.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);
		await pinged;
		const answered = once(answering, 'pong');
		answering.ping();
		await answered;
		vi.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);

		await closed;
		await vi.waitFor(() =>
			expect(onClose).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ code: 1006 })),
		);
		expect(onClose).toHaveBeenCalledOnce();
		expect(answering.readyState).toBe(WebSocket.OPEN);
		const stopped = once(server, 'close');
		server.close();
		answering.close();
		await stopped;
		expect(vi.getTimerCount()).toBe(0);
	});

	it('keeps a silent connection while what was sent to it may still be on the way', async () => {
		vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
		onTestFinished(() => void vi.useRealTimers());
		const { port } = await serve({
			onConnect: (socket) => socket.send(new Uint8Array(HEARTBEAT_JUDGED_BYTES + 1)),
		});
		const client = new WebSocket(`ws://127.0.0.1:${port}/ws`, { autoPong: false });
		onTestFinished(() => client.terminate());
		await once(client, 'message');

		for (let round = 0; round < 3; round += 1) {
			const turns = new Promise((resolve) => setImmediate(() => setImmediate(resolve)));
			vi.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);
			await turns;
		}
		const answered = once(client, 'pong', { signal: AbortSignal.timeout(2000) });
		client.ping();

		await answered;
	});

	it('keeps a connection while a frame of it is still arriving, and ends it once nothing does', async () => {
		vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
		onTestFinished(() => void vi.useRealTimers());
		const onClose = vi.fn();
		const { socket, connections, arrival } = await openRaw({ onClose, onMessage: () => {} });
		await once(socket, 'data');
		const round = async () => {
			const turns = new Promise((resolve) => setImmediate(() => setImmediate(resolve)));
			vi.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);
			await turns;
		};
		const startOfFrame = Buffer.from([0x82, 0xfe, 0x03, 0xe8, 0, 0, 0, 0]);

		/* Loopback delivery is not immediate, so each part is waited for on the server before the round. */
		const send = async (part: Buffer) => {
			const arrived = arrival();
			socket.write(part);
			await arrived;
		};

		await send(startOfFrame);
		for (let part = 0; part < 4; part += 1) {
			await round();
			await send(Buffer.alloc(10));
		}
		await round();
		expect(await connections()).toBe(1);
		await round();

		await vi.waitFor(async () => expect(await connections()).toBe(0));
		await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce());
	});

	it('goes on receiving after a close() that throws for its code', async () => {
		const failures: unknown[] = [];
		const { client, received } = await open({
			onMessage: (socket, message) => {
				if (message.kind !== 'text') return;
				if (message.text !== 'bad') return socket.send(message.text);
				try {
					socket.close(1005);
				} catch (error) {
					failures.push(error);
				}
			},
		});

		client.send('bad');
		client.send('next');

		await vi.waitFor(() => expect(received).toEqual(['next']));
		expect(failures).toEqual([expect.any(RangeError)]);
	});

	it('closes a message over the limit of its route, 1 MiB by default, with 1009', async () => {
		const debug = vi.spyOn(appLogger, 'debug').mockImplementation(() => appLogger);
		const error = vi.spyOn(appLogger, 'error').mockImplementation(() => appLogger);
		error.mockClear();
		const onClose = vi.fn();
		const handler: EcopagesWebSocketHandler = {
			onMessage: (socket, message) => {
				if (message.kind === 'binary') socket.send(String(message.data.byteLength));
			},
			onClose,
		};
		const server = createServer();
		attachNodeHttpWebSocketUpgrades(server, {
			runtimeOrigin: 'http://localhost',
			hostPolicy: anyHostPolicy,
			basePath: '',
			websocketHandlers: new Map([
				['/default', handler],
				['/smaller', { ...handler, maxMessageSize: 8 }],
				['/larger', { ...handler, maxMessageSize: 2 * 1024 * 1024 }],
			]),
		});
		await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
		onTestFinished(() => new Promise<void>((resolve) => server.close(() => resolve())));
		const { port } = server.address() as AddressInfo;
		const send = async (route: string, size: number) => {
			const client = new WebSocket(`ws://127.0.0.1:${port}${route}`);
			onTestFinished(() => client.terminate());
			await once(client, 'open');
			const answer = new Promise<string | number>((resolve) => {
				client.once('message', (data) => resolve(data.toString()));
				client.once('close', (code) => resolve(code));
			});
			client.send(new Uint8Array(size));
			const result = await answer;
			client.close();
			return result;
		};

		for (const [route, limit] of [
			['/default', 1024 * 1024],
			['/smaller', 8],
			['/larger', 2 * 1024 * 1024],
		] as const) {
			expect(await send(route, limit)).toBe(String(limit));
			expect(await send(route, limit + 1)).toBe(1009);
		}

		await vi.waitFor(() => expect(onClose).toHaveBeenCalledTimes(6));
		expect(debug).toHaveBeenCalledWith(expect.stringContaining('Max payload size exceeded'));
		expect(error).not.toHaveBeenCalled();
	});

	it('uncorks a socket as often as it says it is corked, also when the count does not go down', () => {
		const server = new EventEmitter();
		attachNodeHttpWebSocketUpgrades(server as unknown as NodeHttpServer, {
			runtimeOrigin: 'http://localhost',
			hostPolicy: anyHostPolicy,
			basePath: '',
			websocketHandlers: new Map([['/ws', {}]]),
		});
		let calls = 0;
		const socket = {
			writableCorked: 2,
			uncork: vi.fn(() => {
				calls += 1;
				if (calls > 10) throw new Error('uncorked without end');
			}),
			on: vi.fn(),
			destroy: vi.fn(),
			end: vi.fn(),
		};

		server.emit('upgrade', { url: '/other', headers: { host: 'localhost' } }, socket, Buffer.alloc(0));

		expect(socket.uncork).toHaveBeenCalledTimes(2);
	});

	it.each([
		['an HttpError below 500', HttpError.Unauthorized(), 'debug', 'error'],
		['an HttpError of 500 or above', new HttpError(503, 'down'), 'error', 'debug'],
		['any other error', new Error('boom'), 'error', 'debug'],
	] as const)('logs %s from context() at %s', async (_, failure, level, silent) => {
		const logged = vi.spyOn(appLogger, level).mockImplementation(() => appLogger);
		const other = vi.spyOn(appLogger, silent).mockImplementation(() => appLogger);
		onTestFinished(() => void vi.restoreAllMocks());
		logged.mockClear();
		other.mockClear();
		const { read } = await openRaw({
			context: () => {
				throw failure;
			},
		});

		await vi.waitFor(() => expect(read()).toMatch(/^HTTP\/1\.1 \d{3} /));

		expect(logged.mock.calls.some(([message]) => String(message).includes('context()'))).toBe(true);
		expect(other.mock.calls.some(([message]) => String(message).includes('context()'))).toBe(false);
	});

	it('calls no other hook after a failed onConnect', async () => {
		vi.spyOn(appLogger, 'error').mockImplementation(() => appLogger);
		const onMessage = vi.fn();
		const onClose = vi.fn();
		const ready = Promise.withResolvers<void>();
		const { client, received } = await open({ onConnect: () => ready.promise, onMessage, onClose });

		client.send('early');
		await new Promise((resolve) => client.ping(resolve));
		ready.reject(new Error('refused'));

		await vi.waitFor(() => expect(received).toEqual(['close 1011']));
		expect(onMessage).not.toHaveBeenCalled();
		expect(onClose).not.toHaveBeenCalled();
	});

	it('passes an invalid frame received while onConnect is pending to onError, and logs it at debug', async () => {
		const errors = captureProcessErrors();
		const error = vi.spyOn(appLogger, 'error').mockImplementation(() => appLogger);
		const debug = vi.spyOn(appLogger, 'debug').mockImplementation(() => appLogger);
		error.mockClear();
		const ready = Promise.withResolvers<void>();
		const onError = vi.fn();
		const { socket, read } = await openRaw({ onConnect: () => ready.promise, onError });
		await vi.waitFor(() => expect(read()).toContain('101'));

		socket.write(invalidFrame);
		await new Promise((resolve) => socket.once('close', resolve));
		ready.resolve();

		await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce());
		expect(debug).toHaveBeenCalledWith(expect.stringContaining('Invalid WebSocket frame'));
		expect(error).not.toHaveBeenCalled();
		expect(errors).toEqual([]);
	});

	it('runs no hook for a client that reset the connection while context() was pending', async () => {
		const errors = captureProcessErrors();
		const started = Promise.withResolvers<void>();
		const ready = Promise.withResolvers<void>();
		const onConnect = vi.fn();
		const debug = vi.spyOn(appLogger, 'debug').mockImplementation(() => appLogger);
		const { socket } = await openRaw({
			context: async () => {
				started.resolve();
				await ready.promise;
			},
			onConnect,
		});

		await started.promise;
		socket.resetAndDestroy();
		await vi.waitFor(() => expect(debug).toHaveBeenCalledWith(expect.stringContaining('ECONNRESET')));
		ready.resolve();
		await new Promise((resolve) => setImmediate(resolve));

		expect(onConnect).not.toHaveBeenCalled();
		expect(errors).toEqual([]);
	});

	it.each([
		['destroy', undefined],
		['destroy', textFrame],
		['resetAndDestroy', undefined],
	] as const)(
		'releases the socket of a client that leaves by %s during a context() that never settles',
		async (leave, early) => {
			vi.spyOn(appLogger, 'debug').mockImplementation(() => appLogger);
			const context = vi.fn(() => new Promise(() => {}));
			const { socket, connections } = await openRaw({ context });
			await vi.waitFor(() => expect(context).toHaveBeenCalledOnce());

			if (early) await new Promise((resolve) => socket.write(early, resolve));
			socket[leave]();

			await vi.waitFor(async () => expect(await connections()).toBe(0));
		},
	);

	it('passes on what the client sends while context() is pending', async () => {
		const ready = Promise.withResolvers<void>();
		const context = vi.fn(() => ready.promise);
		const onMessage = vi.fn();
		const { socket } = await openRaw({ context, onMessage });
		await vi.waitFor(() => expect(context).toHaveBeenCalledOnce());

		await new Promise((resolve) => socket.write(textFrame, resolve));
		await new Promise((resolve) => setTimeout(resolve, 20));
		ready.resolve();

		await vi.waitFor(() => expect(onMessage).toHaveBeenCalledWith(expect.anything(), { kind: 'text', text: 'x' }));
	});

	it('drops a client that sends too much while context() is pending', async () => {
		const context = vi.fn(() => new Promise(() => {}));
		const { socket, connections } = await openRaw({ context });
		await vi.waitFor(() => expect(context).toHaveBeenCalledOnce());

		socket.write(Buffer.alloc(HELD_MESSAGES_LIMIT.bytes + 1));

		await vi.waitFor(async () => expect(await connections()).toBe(0));
	});

	const refusals: Array<[string, number, RawRequest]> = [
		['a TRACE request', 405, { method: 'TRACE' }],
		['a POST request', 405, { method: 'POST' }],
		['a host the app does not serve', 400, { headers: { host: 'evil.example' } }],
		['another origin', 403, { headers: { origin: 'http://evil.example' } }],
		['an invalid key', 400, { headers: { 'sec-websocket-key': 'x' } }],
		['an unknown version', 400, { headers: { 'sec-websocket-version': '99' } }],
	];

	it.each(refusals)(
		'refuses %s with %i before context(), and closes the connection itself',
		async (_, status, request) => {
			const errors = captureProcessErrors();
			vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger);
			const context = vi.fn();
			const { read, connections } = await openRaw({ context }, { ...request, allowHalfOpen: true });

			await vi.waitFor(() => expect(read()).toMatch(new RegExp(`^HTTP/1.1 ${status} `)));
			await vi.waitFor(async () => expect(await connections()).toBe(0));
			expect(context).not.toHaveBeenCalled();
			expect(errors).toEqual([]);
		},
	);

	it('releases the socket of a client that resets as its Origin is refused', async () => {
		const errors = captureProcessErrors();
		const { socket, connections } = await openRaw({}, { headers: { origin: 'http://evil.example' } });

		await new Promise((resolve) => socket.write('x', resolve));
		socket.resetAndDestroy();

		await vi.waitFor(async () => expect(await connections()).toBe(0));
		expect(errors).toEqual([]);
	});

	it('sends messages in the order of the calls, with a Blob and a close among them', async () => {
		const { client, received } = await open({
			onMessage: (socket) => {
				const reused = new Uint8Array([97]);
				socket.send('first');
				socket.send(new Blob(['blob']));
				socket.send(reused);
				reused.fill(98);
				socket.send('last');
				socket.close(4000);
			},
		});

		client.send('go');

		await vi.waitFor(() => expect(received).toEqual(['first', 'blob', 'a', 'last', 'close 4000']));
	});

	it('leaves out a Blob that cannot be read, and logs it', async () => {
		const errors = captureProcessErrors();
		const log = vi.spyOn(appLogger, 'error').mockImplementation(() => appLogger);
		const unreadable = new Blob(['x']);
		vi.spyOn(unreadable, 'arrayBuffer').mockRejectedValue(new Error('unreadable'));
		const { client, received } = await open({
			onMessage: (socket) => {
				socket.send(unreadable);
				socket.send('next');
			},
		});

		client.send('go');

		await vi.waitFor(() => expect(received).toEqual(['next']));
		expect(log).toHaveBeenCalledWith('[WS:/ws] send failed:', new Error('unreadable'));
		expect(errors).toEqual([]);
	});
});

describe.each([
	['node', process.execPath, []],
	['bun', 'bun', ['run']],
] as const)('attachNodeHttpWebSocketUpgrades in a %s process', (runtime, command, args) => {
	const isInstalled = runtime === 'node' || spawnSync('bun', ['--version']).status === 0;
	type Served = { port: number; lines(): string[]; errorLines(): string[]; isRunning(): boolean };

	/** Serves `/ws` from a process of the runtime, with `handler` as the source of its hooks. */
	async function serveIn(handler: string): Promise<Served> {
		const moduleUrl = (file: string) => JSON.stringify(new URL(file, import.meta.url).href);
		const directory = mkdtempSync(path.join(tmpdir(), 'eco-ws-'));
		onTestFinished(() => rmSync(directory, { recursive: true, force: true }));
		const entry = path.join(directory, 'server.mjs');
		writeFileSync(
			entry,
			`import { createServer } from 'node:http';
			import { setTimeout as delay } from 'node:timers/promises';
			import { existsSync } from 'node:fs';
			let round;
			import { attachNodeHttpWebSocketUpgrades } from ${moduleUrl('./node-http-websocket-upgrades.ts')};
			import { anyHostPolicy } from ${moduleUrl('../../node/host-policy.fixture.ts')};
			const server = createServer((_request, response) => response.end('page'));
			/* Only the heartbeat's interval is held back, to run its round by hand; Bun starts intervals of its own. */
			const realSetInterval = globalThis.setInterval;
			globalThis.setInterval = (beat) => { round = beat; return { unref() {} }; };
			attachNodeHttpWebSocketUpgrades(server, {
				runtimeOrigin: 'http://localhost',
				hostPolicy: anyHostPolicy,
				basePath: '',
				websocketHandlers: new Map([['/ws', ${handler}]]),
			});
			globalThis.setInterval = realSetInterval;
			server.on('upgrade', (_request, socket) => socket.once('close', () => console.log('released')));
			server.listen(0, '127.0.0.1', () => console.log(server.address().port));`,
		);
		const child = spawn(command, [...args, entry], { stdio: ['ignore', 'pipe', 'pipe'] });
		onTestFinished(() => void child.kill('SIGKILL'));
		let errorOutput = '';
		child.stderr.on('data', (chunk) => {
			errorOutput += String(chunk);
			process.stderr.write(chunk);
		});
		let output = '';
		child.stdout.on('data', (chunk) => (output += String(chunk)));
		await vi.waitFor(() => expect(output).toContain('\n'), { timeout: 4000 });
		const port = Number(output.slice(0, output.indexOf('\n')));
		return {
			port,
			lines: () => output.split('\n').slice(1, -1),
			errorLines: () => errorOutput.split('\n'),
			isRunning: () => child.exitCode === null,
		};
	}

	it.skipIf(!isInstalled)(
		'opens a connection whose context() waits, and keeps what the client sent meanwhile',
		async () => {
			const { port } = await serveIn(`{
			context: async () => { await delay(50); return 'user'; },
			onMessage: (socket, message) => socket.send(socket.context + ' ' + message.text),
		}`);
			const socket = connectTcp(port, '127.0.0.1');
			onTestFinished(() => void socket.destroy());
			let text = '';
			socket.on('data', (chunk) => (text += chunk.toString('latin1')));
			const lines = Object.entries(handshake).map(([name, value]) => `${name}: ${value}\r\n`);

			socket.write(`GET /ws HTTP/1.1\r\nHost: localhost\r\nConnection: Upgrade\r\n${lines.join('')}\r\n`);
			socket.write(Buffer.from([0x81, 0x81, 0, 0, 0, 0, 120]));

			await vi.waitFor(() => expect(text).toContain('user x'), { timeout: 4000 });
			expect(text).toMatch(/^HTTP\/1\.1 101 /);
		},
	);

	it.skipIf(!isInstalled)('answers an upgrade on a connection that already answered a request', async () => {
		const { port } = await serveIn(`{ onConnect: (socket) => socket.send('open') }`);
		const lines = Object.entries(handshake).map(([name, value]) => `${name}: ${value}\r\n`);

		for (const [method, answer] of [
			['GET', /^HTTP\/1\.1 101 [\s\S]*open$/],
			['POST', /^HTTP\/1\.1 405 /],
		] as const) {
			const socket = connectTcp(port, '127.0.0.1');
			onTestFinished(() => void socket.destroy());
			let text = '';
			socket.on('data', (chunk) => (text += chunk.toString('latin1')));
			socket.write('GET / HTTP/1.1\r\nHost: localhost\r\n\r\n');
			await vi.waitFor(() => expect(text).toMatch(/page$/), { timeout: 4000 });
			text = '';

			socket.write(`${method} /ws HTTP/1.1\r\nHost: localhost\r\nConnection: Upgrade\r\n${lines.join('')}\r\n`);

			await vi.waitFor(() => expect(text).toMatch(answer), { timeout: 4000 });
		}
	});

	it.skipIf(!isInstalled)('sends a client that was slow for a while the rest of a stream', async () => {
		const chunks = 400;
		const { port } = await serveIn(`{
			onConnect: (socket) => {
				let sent = 0;
				void socket.sendStream(new ReadableStream({
					pull(controller) {
						if (sent++ === ${chunks}) controller.close();
						else controller.enqueue(new Uint8Array(65536));
					},
				})).then(() => socket.close(1000));
			},
		}`);
		const client = new WebSocket(`ws://127.0.0.1:${port}/ws`);
		onTestFinished(() => client.terminate());
		let received = 0;
		client.on('message', (data: Buffer) => (received += data.length));
		await once(client, 'open');
		client.pause();
		await new Promise((resolve) => setTimeout(resolve, 300));
		client.resume();

		await once(client, 'close', { signal: AbortSignal.timeout(4000) });
		expect(received).toBe(chunks * 65536);
	});

	it.skipIf(!isInstalled)(
		'ends a connection whose client does not read, and runs onClose with 1006',
		{ timeout: 20_000 },
		async () => {
			const { port, lines, errorLines, isRunning } = await serveIn(`{
				onMessage: (socket, message) => socket.send(message.data),
				onClose: (_socket, event) => console.log('closed ' + event.code),
			}`);
			const client = new WebSocket(`ws://127.0.0.1:${port}/ws`);
			onTestFinished(() => client.terminate());
			client.on('error', () => {});
			await once(client, 'open');
			client.pause();
			const message = new Uint8Array(1024 * 1024);

			for (let i = 0; i < 64; i++) client.send(message);

			await vi.waitFor(
				() => expect(lines().filter((line) => line.startsWith('closed'))).toEqual(['closed 1006']),
				{
					timeout: 15_000,
				},
			);
			expect(errorLines().filter((line) => line.includes('does not read'))).toHaveLength(1);
			expect(isRunning()).toBe(true);
		},
	);

	/** Asks `/ws` for an upgrade over TCP. */
	function requestUpgrade(port: number): Socket {
		const socket = connectTcp(port, '127.0.0.1');
		onTestFinished(() => void socket.destroy());
		socket.on('error', () => {});
		const lines = Object.entries(handshake).map(([name, value]) => `${name}: ${value}\r\n`);
		socket.write(`GET /ws HTTP/1.1\r\nHost: localhost\r\nConnection: Upgrade\r\n${lines.join('')}\r\n`);
		return socket;
	}

	it.skipIf(!isInstalled).each(['end', 'destroy', 'resetAndDestroy'] as const)(
		'releases the socket of a client that leaves by %s during a context() that never settles',
		async (leave) => {
			const { port, lines, isRunning } = await serveIn(`{
				context: () => { console.log('context'); return new Promise(() => {}); },
				onConnect: () => console.log('connected'),
			}`);
			const socket = requestUpgrade(port);
			await vi.waitFor(() => expect(lines()).toContain('context'), { timeout: 4000 });

			socket[leave]();

			await vi.waitFor(() => expect(lines()).toContain('released'), { timeout: 4000 });
			expect(lines()).not.toContain('connected');
			expect(isRunning()).toBe(true);
		},
	);

	it.skipIf(!isInstalled)('logs what a hook throws or rejects with, and goes on serving', async () => {
		const { port, lines, isRunning } = await serveIn(`{
			onMessage: (socket, message) => {
				if (message.text === 'throw') throw null;
				if (message.text === 'reject') return Promise.reject(Object.create(null));
				socket.send(message.text);
			},
			onClose: () => { console.log('onClose'); throw new Error('boom'); },
		}`);
		const roundTrip = async (...messages: string[]) => {
			const client = new WebSocket(`ws://127.0.0.1:${port}/ws`);
			onTestFinished(() => client.terminate());
			await once(client, 'open');
			const reply = once(client, 'message', { signal: AbortSignal.timeout(4000) });
			for (const message of messages) client.send(message);
			expect(String((await reply)[0])).toBe(messages.at(-1));
			client.close();
		};

		await roundTrip('throw', 'reject', 'first');
		await vi.waitFor(() => expect(lines()).toContain('onClose'), { timeout: 4000 });
		await roundTrip('second');

		expect(isRunning()).toBe(true);
	});

	it.skipIf(!isInstalled)('tells onClose 1009 for a message over the limit, whole or fragmented', async () => {
		const { port, lines } = await serveIn(`{
			maxMessageSize: 16,
			onMessage: () => {},
			onClose: (_socket, event) => console.log('closed ' + event.code + ' ' + event.wasClean),
		}`);

		for (const fragments of [[17], [9, 8]]) {
			const client = new WebSocket(`ws://127.0.0.1:${port}/ws`);
			onTestFinished(() => client.terminate());
			await once(client, 'open');
			fragments.forEach((size, index) =>
				client.send(new Uint8Array(size), { fin: index === fragments.length - 1 }),
			);
		}

		await vi.waitFor(() => expect(lines().filter((line) => line.startsWith('closed'))).toHaveLength(2), {
			timeout: 4000,
		});
		expect(lines().filter((line) => line.startsWith('closed'))).toEqual(['closed 1009 false', 'closed 1009 false']);
	});

	/* The string limit is some hundred MiB, so the failure to convert is stubbed for one length. */
	it.skipIf(!isInstalled)(
		'closes with 1009 for a text message that cannot become a string, and goes on',
		async () => {
			const { port, lines, errorLines, isRunning } = await serveIn(`(() => {
			const toString = Buffer.prototype.toString;
			Buffer.prototype.toString = function (...args) {
				if (this.length !== 1234) return toString.apply(this, args);
				throw Object.assign(new Error('Cannot create a string'), { code: 'ERR_STRING_TOO_LONG' });
			};
			return {
				onMessage: (socket, message) => console.log('message ' + message.text),
				onError: (socket, error) => {
					console.log('error ' + error.code);
					socket.close(4001);
				},
				onClose: (_socket, event) => console.log('closed ' + event.code),
			};
		})()`);
			const hooks = () => lines().filter((line) => line !== 'released');

			for (let visitor = 0; visitor < 2; visitor += 1) {
				const client = new WebSocket(`ws://127.0.0.1:${port}/ws`);
				onTestFinished(() => client.terminate());
				await once(client, 'open');
				const closed = once(client, 'close', { signal: AbortSignal.timeout(4000) });
				client.send('a'.repeat(1234));
				client.send('a'.repeat(1234));
				client.send('later');
				expect((await closed)[0]).toBe(1009);
			}

			await vi.waitFor(() => expect(hooks()).toHaveLength(4), { timeout: 4000 });
			const one = ['error ERR_STRING_TOO_LONG', 'closed 1009'];
			expect(hooks()).toEqual([...one, ...one]);
			expect(errorLines().filter((line) => line.includes('sent a message over'))).toHaveLength(1);
			expect(isRunning()).toBe(true);
		},
	);

	it.skipIf(!isInstalled)('ends a silent client with 1006', async () => {
		const { port, lines } = await serveIn(`{
			onConnect: () => {
				setImmediate(() => {
					round();
					setImmediate(() => setImmediate(() => round()));
				});
			},
			onClose: (_socket, event) => console.log('closed ' + event.code),
		}`);
		const client = new WebSocket(`ws://127.0.0.1:${port}/ws`, { autoPong: false });
		onTestFinished(() => client.terminate());
		client.on('error', () => {});

		await vi.waitFor(() => expect(lines()).toContain('closed 1006'), { timeout: 4000 });
	});

	it.skipIf(!isInstalled)('counts a pong that waited unread while the event loop was blocked', async () => {
		const directory = mkdtempSync(path.join(tmpdir(), 'eco-ws-pong-'));
		onTestFinished(() => rmSync(directory, { recursive: true, force: true }));
		const marker = path.join(directory, 'ponged');
		const { port, lines } = await serveIn(`{
			onConnect: () => {
				const block = () => {
					const end = Date.now() + 5000;
					while (!existsSync(${JSON.stringify(marker)}) && Date.now() < end);
				};
				setImmediate(() => {
					round();
					setImmediate(() => {
						setTimeout(() => {
							round();
							setImmediate(() => setImmediate(() => console.log('judged')));
						}, 1);
						block();
					});
				});
			},
			onClose: () => console.log('closed'),
		}`);
		const client = new WebSocket(`ws://127.0.0.1:${port}/ws`);
		onTestFinished(() => client.terminate());
		client.once('ping', () => writeFileSync(marker, ''));

		await vi.waitFor(() => expect(lines()).toContain('judged'), { timeout: 8000 });
		const answered = once(client, 'pong', { signal: AbortSignal.timeout(2000) });
		client.ping();

		await answered;
		expect(lines()).not.toContain('closed');
	});

	it.skipIf(!isInstalled)('takes a message of 1 MiB by default, and closes a larger one with 1009', async () => {
		const { port, lines, isRunning } = await serveIn(`{
			onMessage: (socket, message) => socket.send(String(message.data.byteLength)),
			onClose: () => console.log('closed'),
		}`);
		const client = new WebSocket(`ws://127.0.0.1:${port}/ws`);
		onTestFinished(() => client.terminate());
		await once(client, 'open');
		const reply = once(client, 'message', { signal: AbortSignal.timeout(4000) });
		client.send(new Uint8Array(1024 * 1024));
		expect(String((await reply)[0])).toBe(String(1024 * 1024));
		const closed = once(client, 'close', { signal: AbortSignal.timeout(4000) });

		client.send(new Uint8Array(1024 * 1024 + 1));

		expect((await closed)[0]).toBe(1009);
		await vi.waitFor(() => expect(lines()).toContain('closed'), { timeout: 4000 });
		expect(isRunning()).toBe(true);
	});
});
