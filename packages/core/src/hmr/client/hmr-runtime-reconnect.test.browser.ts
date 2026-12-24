import { afterAll, expect, it, vi } from 'vitest';
import { DEV_CHANGE_META } from '../../client/navigation-attributes.ts';
import { DEV_CHANGE_PARAM } from '../dev-recovery-events.ts';
import { FakeSocket } from './fake-socket.test-helpers.ts';

afterAll(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

it('names the newest change it received when it connects again, not the one of the head a router brought', async () => {
	vi.spyOn(console, 'log').mockImplementation(() => undefined);
	vi.stubGlobal('WebSocket', FakeSocket);
	const meta = document.createElement('meta');
	meta.name = DEV_CHANGE_META;
	meta.content = '3';
	document.head.append(meta);
	await import('./hmr-runtime.ts');
	const change = () => new URL(FakeSocket.instances.at(-1)!.url).searchParams.get(DEV_CHANGE_PARAM);
	expect(change()).toBe('3');
	const reconnect = () => {
		FakeSocket.instances.at(-1)!.emit('close');
		vi.runOnlyPendingTimers();
	};
	vi.useFakeTimers();
	try {
		meta.content = '9';
		reconnect();
		expect(change()).toBe('3');
		FakeSocket.instances.at(-1)!.receive({ type: 'errors-changed', change: 4 });
		reconnect();
		expect(FakeSocket.instances).toHaveLength(3);
		expect(change()).toBe('4');
	} finally {
		vi.useRealTimers();
	}
});
