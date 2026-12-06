import assert from 'node:assert/strict';
import { lookup } from 'node:dns/promises';
import { createServer as createNetServer } from 'node:net';
import { describe, expect, it, vi } from 'vitest';
import { isPortInUseError, isPortAvailable, PortManager } from './port-manager.ts';

const clackPrompt = vi.hoisted(() => ({ prompt: vi.fn(async () => true) }));

vi.mock('./port-manager-default-prompt.ts', () => ({
	createClackDefaultPrompt: () => clackPrompt.prompt,
}));

function eaddrInUse(port: number): Error {
	const error = new Error(`listen EADDRINUSE: address already in use 127.0.0.1:${port}`);
	Object.assign(error, { code: 'EADDRINUSE', syscall: 'listen', errno: -48 });
	return error;
}

async function listenOnOccupiedPort(): Promise<unknown> {
	const holder = createNetServer();
	await new Promise<void>((resolve) => holder.listen(0, '127.0.0.1', resolve));
	const occupiedPort = (holder.address() as { port: number }).port;
	const contender = createNetServer();
	try {
		return await new Promise<unknown>((resolve) => {
			contender.once('error', resolve);
			contender.listen(occupiedPort, '127.0.0.1');
		});
	} finally {
		await new Promise<void>((resolve) => holder.close(() => resolve()));
	}
}

describe('isPortInUseError', () => {
	it('matches the error Node raises when listening on an occupied port', async () => {
		expect(isPortInUseError(await listenOnOccupiedPort())).toBe(true);
	});

	it('does not match a message that only mentions the port', () => {
		const error = new Error('Failed to start server. Is port 3000 in use?');
		Object.assign(error, { syscall: 'listen' });
		expect(isPortInUseError(error)).toBe(false);
	});

	it('does not match unrelated errors', () => {
		const error = new Error('permission denied');
		Object.assign(error, { code: 'EACCES', syscall: 'open' });
		expect(isPortInUseError(error)).toBe(false);
	});

	it('handles string errors without crashing', () => {
		expect(isPortInUseError('something else')).toBe(false);
	});
});

describe('isPortAvailable', () => {
	it('uses a real socket probe', async () => {
		const holder = createNetServer();
		await new Promise<void>((resolve) => holder.listen(0, '127.0.0.1', resolve));
		const occupiedPort = (holder.address() as { port: number }).port;

		try {
			expect(await isPortAvailable(occupiedPort, '127.0.0.1')).toBe(false);
		} finally {
			await new Promise<void>((resolve) => holder.close(() => resolve()));
		}

		expect(await isPortAvailable(occupiedPort, '127.0.0.1')).toBe(true);
	});

	it('probes the address the hostname resolves to', async () => {
		const { address } = await lookup('localhost');
		const holder = createNetServer();
		await new Promise<void>((resolve) => holder.listen(0, address, resolve));
		const occupiedPort = (holder.address() as { port: number }).port;

		try {
			expect(await isPortAvailable(occupiedPort, 'localhost')).toBe(false);
		} finally {
			await new Promise<void>((resolve) => holder.close(() => resolve()));
		}

		expect(await isPortAvailable(occupiedPort, 'localhost')).toBe(true);
	});

	it('reports a hostname that does not resolve as unavailable', async () => {
		expect(await isPortAvailable(49152, 'does-not-exist.invalid')).toBe(false);
	});
});

describe('PortManager', () => {
	it('binds the preferred port when it is free', async () => {
		const startOnPort = vi.fn<(port: number) => Promise<number | null>>().mockImplementation(async (port) => port);

		const manager = new PortManager({ startOnPort });
		const bound = await manager.bind({ preferredPort: 3000, allowPortFallback: true });

		expect(bound).toBe(3000);
		assert.equal(startOnPort.mock.calls.length, 1);
	});

	it('throws after retries when fallback is disabled and non-interactive (explicit port, CI)', async () => {
		const startOnPort = vi.fn<(port: number) => Promise<number | null>>().mockRejectedValue(eaddrInUse(3000));

		const manager = new PortManager({
			startOnPort,
			interactive: false,
			releaseRaceRetries: 2,
			releaseRaceDelayMs: 0,
		});

		await expect(manager.bind({ preferredPort: 3000, allowPortFallback: false })).rejects.toMatchObject({
			code: 'EADDRINUSE',
		});

		expect(startOnPort.mock.calls).toEqual([[3000], [3000]]);
	});

	it('prompts the user even when fallback is enabled (default port, interactive)', async () => {
		const startOnPort = vi.fn<(port: number) => Promise<number | null>>().mockImplementation(async (port) => {
			if (port === 3000) {
				throw eaddrInUse(3000);
			}

			return port;
		});

		const prompt = vi.fn<(message: string, timeoutMs: number) => Promise<boolean>>().mockResolvedValue(true);
		const probePort = vi.fn<(port: number) => Promise<boolean>>().mockResolvedValue(true);
		const warn = vi.fn();

		const manager = new PortManager({
			startOnPort,
			prompt,
			interactive: true,
			probePort,
			warn,
			releaseRaceDelayMs: 0,
		});

		const bound = await manager.bind({ preferredPort: 3000, allowPortFallback: true });

		expect(prompt).toHaveBeenCalledTimes(1);
		expect(prompt.mock.calls[0]?.[0]).toContain('Port 3000 is already in use');
		expect(prompt.mock.calls[0]?.[0]).toContain('next free: 3001');
		expect(prompt.mock.calls[0]?.[0]).toContain('auto-yes');
		expect(bound).toBe(3001);
		expect(warn).toHaveBeenCalledWith(
			expect.stringContaining('Port 3000 is in use; serving on port 3001 instead.'),
		);
	});

	it('prompts the user when port is pinned (explicit port, interactive)', async () => {
		const startOnPort = vi.fn<(port: number) => Promise<number | null>>().mockImplementation(async (port) => {
			if (port === 3000) {
				throw eaddrInUse(3000);
			}

			return port;
		});

		const prompt = vi.fn<(message: string, timeoutMs: number) => Promise<boolean>>().mockResolvedValue(true);
		const probePort = vi.fn<(port: number) => Promise<boolean>>().mockResolvedValue(true);

		const manager = new PortManager({
			startOnPort,
			prompt,
			interactive: true,
			probePort,
			releaseRaceDelayMs: 0,
		});

		const bound = await manager.bind({ preferredPort: 3000, allowPortFallback: false });

		expect(prompt).toHaveBeenCalledTimes(1);
		expect(bound).toBe(3001);
	});

	it('rejects when the user declines the prompt (stays on preferred port)', async () => {
		const startOnPort = vi.fn<(port: number) => Promise<number | null>>().mockRejectedValue(eaddrInUse(3000));

		const prompt = vi.fn().mockResolvedValue(false);

		const manager = new PortManager({
			startOnPort,
			prompt,
			interactive: true,
			probePort: vi.fn().mockResolvedValue(true),
			releaseRaceDelayMs: 0,
		});

		await expect(manager.bind({ preferredPort: 3000, allowPortFallback: false })).rejects.toMatchObject({
			code: 'EADDRINUSE',
		});
	});

	it('declines also fail when the default port was used', async () => {
		const startOnPort = vi.fn<(port: number) => Promise<number | null>>().mockRejectedValue(eaddrInUse(3000));

		const prompt = vi.fn().mockResolvedValue(false);

		const manager = new PortManager({
			startOnPort,
			prompt,
			interactive: true,
			probePort: vi.fn().mockResolvedValue(true),
			releaseRaceDelayMs: 0,
		});

		await expect(manager.bind({ preferredPort: 3000, allowPortFallback: true })).rejects.toMatchObject({
			code: 'EADDRINUSE',
		});
	});

	it('asks nothing on a terminal without a prompt, so a pinned port that is taken fails', async () => {
		const startOnPort = vi.fn<(port: number) => Promise<number | null>>().mockRejectedValue(eaddrInUse(3000));

		const manager = new PortManager({ startOnPort, interactive: true, releaseRaceDelayMs: 0 });

		await expect(manager.bind({ preferredPort: 3000, allowPortFallback: false })).rejects.toMatchObject({
			code: 'EADDRINUSE',
		});
		expect(clackPrompt.prompt).not.toHaveBeenCalled();
	});

	it('silently falls back when non-interactive and fallback is allowed (default port, CI)', async () => {
		const startOnPort = vi.fn<(port: number) => Promise<number | null>>().mockImplementation(async (port) => {
			if (port === 3000) {
				throw eaddrInUse(3000);
			}

			return port;
		});

		const prompt = vi.fn().mockResolvedValue(true);
		const warn = vi.fn();

		const manager = new PortManager({
			startOnPort,
			prompt,
			interactive: false,
			warn,
			releaseRaceDelayMs: 0,
		});

		const bound = await manager.bind({ preferredPort: 3000, allowPortFallback: true });

		expect(prompt).not.toHaveBeenCalled();
		expect(bound).toBe(3001);
		expect(warn).toHaveBeenCalled();
	});

	it('does not prompt or fall back when non-interactive and port is pinned (explicit port, CI)', async () => {
		const startOnPort = vi.fn<(port: number) => Promise<number | null>>().mockRejectedValue(eaddrInUse(3000));

		const prompt = vi.fn().mockResolvedValue(true);

		const manager = new PortManager({
			startOnPort,
			prompt,
			interactive: false,
			releaseRaceDelayMs: 0,
		});

		await expect(manager.bind({ preferredPort: 3000, allowPortFallback: false })).rejects.toMatchObject({
			code: 'EADDRINUSE',
		});
		expect(prompt).not.toHaveBeenCalled();
	});

	it('returns null without prompting or scanning when the factory declines without a collision', async () => {
		const startOnPort = vi.fn<(port: number) => Promise<number | null>>().mockResolvedValue(null);

		const prompt = vi.fn();
		const warn = vi.fn();

		const manager = new PortManager({
			startOnPort,
			interactive: true,
			prompt,
			warn,
			releaseRaceDelayMs: 0,
		});

		const bound = await manager.bind({ preferredPort: 3000, allowPortFallback: true });

		expect(bound).toBeNull();
		assert.equal(startOnPort.mock.calls.length, 1);
		expect(prompt).not.toHaveBeenCalled();
		expect(warn).not.toHaveBeenCalled();
	});

	it('returns null when every fallback port is taken', async () => {
		const startOnPort = vi.fn<(port: number) => Promise<number | null>>().mockRejectedValue(eaddrInUse(0));

		const manager = new PortManager({
			startOnPort,
			interactive: false,
			maxPortOffset: 3,
			releaseRaceRetries: 1,
			releaseRaceDelayMs: 0,
		});

		const bound = await manager.bind({ preferredPort: 3000, allowPortFallback: true });
		expect(bound).toBeNull();
	});

	it('rethrows non-EADDRINUSE errors immediately', async () => {
		const startOnPort = vi.fn<(port: number) => Promise<number | null>>().mockRejectedValue(new Error('boom'));

		const manager = new PortManager({
			startOnPort,
			interactive: false,
			releaseRaceRetries: 2,
			releaseRaceDelayMs: 0,
		});

		await expect(manager.bind({ preferredPort: 3000, allowPortFallback: true })).rejects.toThrow('boom');

		expect(startOnPort.mock.calls).toEqual([[3000]]);
	});
});
