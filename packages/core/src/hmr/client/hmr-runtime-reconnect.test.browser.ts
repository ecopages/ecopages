import { afterAll, expect, it, vi } from 'vitest';
import { getEcoNavigationRuntime } from '../../client.ts';
import { DEV_CHANGE_META } from '../../client/navigation-attributes.ts';
import { DEV_CHANGE_PARAM, DEV_CONFIRM_EVENT, DEV_RECOVER_EVENT } from '../dev-recovery-events.ts';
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

it('does not confirm its version once the server asked it to recover, even before it acts on that', async () => {
	vi.spyOn(console, 'log').mockImplementation(() => undefined);
	vi.stubGlobal('WebSocket', FakeSocket);
	const meta = document.createElement('meta');
	meta.name = 'eco-browser-build';
	meta.content = 'a1b2.3';
	document.head.append(meta);
	const answer = Promise.withResolvers<Response>();
	vi.stubGlobal(
		'fetch',
		vi.fn(() => answer.promise),
	);
	await import('./hmr-runtime.ts');
	const seen: string[] = [];
	const note = (event: Event) => seen.push(event.type);
	window.addEventListener(DEV_CONFIRM_EVENT, note);
	window.addEventListener(DEV_RECOVER_EVENT, note);
	const pending = vi.spyOn(getEcoNavigationRuntime(), 'hasPendingNavigationTransaction').mockReturnValue(true);
	const socket = FakeSocket.instances.at(-1)!;

	socket.emit('open');
	socket.receive({ type: 'reload', reason: 'missed-change' });
	answer.resolve(new Response('a1b2.3'));
	await new Promise((resolve) => setTimeout(resolve, 50));
	expect(seen).toEqual([]);

	pending.mockReturnValue(false);
	await vi.waitFor(() => expect(seen).toEqual([DEV_RECOVER_EVENT]));
	window.removeEventListener(DEV_CONFIRM_EVENT, note);
	window.removeEventListener(DEV_RECOVER_EVENT, note);
});
