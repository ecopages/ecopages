import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NodeClientBridge } from './node-client-bridge.ts';
import { nextHmrBatch } from '../shared/hmr/hmr-batch.ts';

// ---------------------------------------------------------------------------
// Minimal WebSocket mock — only the surface that NodeClientBridge touches
// ---------------------------------------------------------------------------
function createMockWs(readyState = 1 /* OPEN */) {
	return {
		readyState,
		send: vi.fn(),
	};
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------
describe('NodeClientBridge', () => {
	let bridge: NodeClientBridge;

	beforeEach(() => {
		bridge = new NodeClientBridge({ srcDir: '/app/src', distDir: '/app/dist/client', basePath: '' });
	});

	afterEach(() => {
		bridge.destroy();
	});

	// ── subscribe / unsubscribe ─────────────────────────────────────────────

	describe('subscribe / unsubscribe', () => {
		it('increments subscriberCount when a socket is added', () => {
			const ws = createMockWs();
			bridge.subscribe(ws as never);
			expect(bridge.subscriberCount).toBe(1);
		});

		it('decrements subscriberCount when a socket is removed', () => {
			const ws = createMockWs();
			bridge.subscribe(ws as never);
			bridge.unsubscribe(ws as never);
			expect(bridge.subscriberCount).toBe(0);
		});

		it('handles unsubscribing a socket that was never added', () => {
			const ws = createMockWs();
			expect(() => bridge.unsubscribe(ws as never)).not.toThrow();
		});
	});

	// ── broadcast ──────────────────────────────────────────────────────────

	describe('broadcast', () => {
		it('sends the serialised event to all OPEN subscribers', () => {
			const ws1 = createMockWs(1);
			const ws2 = createMockWs(1);
			bridge.subscribe(ws1 as never);
			bridge.subscribe(ws2 as never);

			bridge.broadcast({ type: 'reload' });

			expect(ws1.send).toHaveBeenCalledWith(JSON.stringify({ type: 'reload' }));
			expect(ws2.send).toHaveBeenCalledWith(JSON.stringify({ type: 'reload' }));
		});

		it('does NOT send to a socket that is not OPEN (readyState !== 1)', () => {
			const closedWs = createMockWs(3 /* CLOSED */);
			bridge.subscribe(closedWs as never);

			bridge.broadcast({ type: 'reload' });

			expect(closedWs.send).not.toHaveBeenCalled();
		});
	});

	// ── convenience helpers ────────────────────────────────────────────────

	describe('convenience broadcast helpers', () => {
		it('reload() broadcasts a reload event', () => {
			const ws = createMockWs();
			bridge.subscribe(ws as never);

			bridge.reload();

			expect(ws.send).toHaveBeenCalledWith(JSON.stringify({ type: 'reload' }));
		});

		it('cssUpdate() broadcasts a css-update event with the href of the changed stylesheet', () => {
			const ws = createMockWs();
			bridge.subscribe(ws as never);

			bridge.cssUpdate('/app/src/a/style.css');

			const payload = JSON.parse((ws.send as ReturnType<typeof vi.fn>).mock.calls[0][0]);
			expect(payload.type).toBe('css-update');
			expect(payload.path).toBe('/assets/a/style.css');
			expect(typeof payload.timestamp).toBe('number');
		});

		it('cssUpdate() broadcasts nothing for a stylesheet without an href to refresh', () => {
			const ws = createMockWs();
			bridge.subscribe(ws as never);

			bridge.cssUpdate('/vendor/theme.css');

			expect(ws.send).not.toHaveBeenCalled();
		});

		it('update() broadcasts an update event with path and timestamp', () => {
			const ws = createMockWs();
			bridge.subscribe(ws as never);

			bridge.update('/pages/index.ts');

			const payload = JSON.parse((ws.send as ReturnType<typeof vi.fn>).mock.calls[0][0]);
			expect(payload.type).toBe('update');
			expect(payload.path).toBe('/pages/index.ts');
		});

		it('update() sends each update in a batch of its own, numbered after every earlier batch', () => {
			const ws = createMockWs();
			bridge.subscribe(ws as never);
			const firstBatch = nextHmrBatch();

			bridge.update('/pages/index.ts');
			bridge.update('/pages/about.ts');

			const [first, second] = (ws.send as ReturnType<typeof vi.fn>).mock.calls.map(
				([payload]) => JSON.parse(payload as string).batch as number,
			);
			expect(first).toBeGreaterThan(firstBatch);
			expect(second).toBeGreaterThan(first!);
		});

		it('error() broadcasts an error event with the message', () => {
			const ws = createMockWs();
			bridge.subscribe(ws as never);

			bridge.error('build failed');

			expect(ws.send).toHaveBeenCalledWith(JSON.stringify({ type: 'error', message: 'build failed' }));
		});
	});

	// ── destroy ────────────────────────────────────────────────────────────

	describe('destroy()', () => {
		it('clears all subscribers', () => {
			bridge.subscribe(createMockWs() as never);
			bridge.subscribe(createMockWs() as never);

			bridge.destroy();

			expect(bridge.subscriberCount).toBe(0);
		});

		it('is safe to call destroy() multiple times', () => {
			expect(() => {
				bridge.destroy();
				bridge.destroy();
			}).not.toThrow();
		});
	});
});
