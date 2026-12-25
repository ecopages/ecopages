import { beforeAll, afterAll, afterEach, expect, it, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import type {} from '@ecopages/core/declarations';
import { ECO_NAVIGATION_LIFECYCLE_EVENTS } from '@ecopages/core/client';
import { subscribeToBuildErrors, type BuildErrorSnapshot } from '@ecopages/core/dev-client';
import { EcoDevToolbar } from './eco-dev-toolbar.tsx';
import { ensureDevToolbarStyles } from './ensure-dev-toolbar-styles.ts';

const BUILD_ERROR_OVERLAY_ID = '__ecopages_build_error__';

class FakeSocket {
	static readonly instances: FakeSocket[] = [];
	private readonly listeners = new Map<string, (event: { data?: string }) => unknown>();

	readonly url: string;

	constructor(url: string) {
		this.url = url;
		FakeSocket.instances.push(this);
	}

	addEventListener(type: string, listener: (event: { data?: string }) => unknown): void {
		this.listeners.set(type, listener);
	}

	receive(payload: object): void {
		this.listeners.get('message')?.({ data: JSON.stringify(payload) });
	}
}

afterAll(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

beforeAll(async () => {
	vi.spyOn(console, 'error').mockImplementation(() => undefined);
	vi.spyOn(console, 'log').mockImplementation(() => undefined);
	vi.stubGlobal('WebSocket', FakeSocket);
	await import('@ecopages/core/hmr/client/hmr-runtime');
});

afterEach(() => {
	FakeSocket.instances[0]!.receive({ type: 'css-update' });
	document.querySelector('eco-dev-toolbar')?.remove();
});

it('shows unique errors in the toolbar, reveals stealth mode, and clears after recovery', async () => {
	ensureDevToolbarStyles();
	const toolbar = EcoDevToolbar.mount();
	toolbar.applyPreferences({ stealth: true });
	const socket = FakeSocket.instances[0]!;
	socket.receive({ type: 'error', message: 'syntax error <script> in widget.ts' });
	socket.receive({ type: 'error', message: 'syntax error <script> in widget.ts' });
	socket.receive({ type: 'error', message: 'second failure' });
	await vi.waitFor(() => expect(toolbar.querySelectorAll('pre').length).toBe(2));
	expect(toolbar.querySelector('pre')?.textContent).toBe('syntax error <script> in widget.ts');
	expect(toolbar.querySelector('pre script')).toBeNull();
	expect(document.getElementById(BUILD_ERROR_OVERLAY_ID)).toBeNull();
	expect(toolbar.querySelector('[aria-label="Build errors"] .eco-dev-toolbar__badge')?.textContent).toBe('2');
	expect(toolbar.querySelector('.eco-dev-toolbar__shell')?.getAttribute('data-stealth')).toBeNull();
	await userEvent.click(toolbar.querySelector<HTMLButtonElement>('button[aria-label="Build errors"]')!);
	await vi.waitFor(() =>
		expect(toolbar.querySelector('button[aria-label="Build errors"]')?.getAttribute('aria-pressed')).toBe('false'),
	);
	await userEvent.click(toolbar.querySelector<HTMLButtonElement>('button[aria-label="Build errors"]')!);
	await vi.waitFor(() =>
		expect(toolbar.querySelector('button[aria-label="Build errors"]')?.getAttribute('aria-pressed')).toBe('true'),
	);
	socket.receive({ type: 'css-update' });
	await vi.waitFor(() => expect(toolbar.querySelectorAll('pre').length).toBe(0));
	expect(toolbar.querySelector('[aria-label="Build errors"] .eco-dev-toolbar__badge')).toBeNull();
	toolbar.applyPreferences({ stealth: false });
});

it.each([ECO_NAVIGATION_LIFECYCLE_EVENTS.AFTER_SWAP, ECO_NAVIGATION_LIFECYCLE_EVENTS.PAGE_LOAD])(
	'keeps an error open when the page reload of the same edit ends after it (%s)',
	async (event) => {
		const toolbar = EcoDevToolbar.mount();
		const isPressed = (label: string) =>
			toolbar.querySelector(`button[aria-label="${label}"]`)?.getAttribute('aria-pressed');
		FakeSocket.instances[0]!.receive({ type: 'error', message: 'failed rebuild' });
		await vi.waitFor(() => expect(isPressed('Build errors')).toBe('true'));

		document.dispatchEvent(new CustomEvent(event));
		await new Promise((resolve) => requestAnimationFrame(resolve));

		expect(isPressed('Build errors')).toBe('true');
		expect(toolbar.querySelector<HTMLElement>('section[aria-label="Build errors"]')?.hidden).toBe(false);

		await userEvent.click(toolbar.querySelector<HTMLButtonElement>('button[aria-label="Settings"]')!);
		await vi.waitFor(() => expect(isPressed('Settings')).toBe('true'));
		document.dispatchEvent(new CustomEvent(event));
		await vi.waitFor(() => expect(isPressed('Settings')).toBe('false'));
	},
);

it('moves a pending fallback into a late toolbar and restores fallback after unmount', async () => {
	const socket = FakeSocket.instances[0]!;
	socket.receive({ type: 'error', message: 'pending error' });
	expect(document.getElementById(BUILD_ERROR_OVERLAY_ID)?.textContent).toContain('pending error');
	await userEvent.click(document.getElementById(BUILD_ERROR_OVERLAY_ID)!.querySelector<HTMLButtonElement>('button')!);
	expect(document.getElementById(BUILD_ERROR_OVERLAY_ID)).toBeNull();
	const toolbar = EcoDevToolbar.mount();
	await vi.waitFor(() => expect(toolbar.querySelector('pre')?.textContent).toBe('pending error'));
	expect(toolbar.querySelectorAll('pre')).toHaveLength(1);
	expect(document.getElementById(BUILD_ERROR_OVERLAY_ID)).toBeNull();
	toolbar.remove();
	socket.receive({ type: 'error', message: 'unmounted error' });
	expect(document.getElementById(BUILD_ERROR_OVERLAY_ID)?.textContent).toContain('unmounted error');
	socket.receive({ type: 'css-update' });
	document.documentElement.append(toolbar);
	await vi.waitFor(() => expect(toolbar.querySelector('pre')).toBeNull());
	expect(toolbar.querySelector('[aria-label="Build errors"] .eco-dev-toolbar__badge')).toBeNull();
});

it('lets a custom client claim errors synchronously and leaves fallback for unclaimed errors', () => {
	const unsubscribe = subscribeToBuildErrors((snapshot) => snapshot.claim());
	try {
		FakeSocket.instances[0]!.receive({ type: 'error', message: 'custom presentation' });
		expect(document.getElementById(BUILD_ERROR_OVERLAY_ID)).toBeNull();
	} finally {
		unsubscribe();
	}
	FakeSocket.instances[0]!.receive({ type: 'error', message: 'unclaimed error' });
	expect(document.getElementById(BUILD_ERROR_OVERLAY_ID)?.textContent).toContain('unclaimed error');
});

it('hands every active error to a custom client that subscribes late and tells it when they clear', () => {
	const socket = FakeSocket.instances[0]!;
	socket.receive({ type: 'error', message: 'first failure' });
	socket.receive({ type: 'error', message: 'second failure' });
	expect(document.getElementById(BUILD_ERROR_OVERLAY_ID)?.querySelectorAll('pre')).toHaveLength(2);
	const received: Array<readonly string[]> = [];
	const unsubscribe = subscribeToBuildErrors((snapshot: BuildErrorSnapshot) => {
		received.push(snapshot.messages);
		snapshot.claim();
	});
	try {
		expect(received).toEqual([['first failure', 'second failure']]);
		expect(document.getElementById(BUILD_ERROR_OVERLAY_ID)).toBeNull();
		socket.receive({ type: 'css-update' });
		expect(received).toEqual([['first failure', 'second failure'], []]);
	} finally {
		unsubscribe();
	}
});
