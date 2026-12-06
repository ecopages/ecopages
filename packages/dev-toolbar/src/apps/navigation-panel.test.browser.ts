import { expect, it, vi } from 'vitest';
import { EcoDevToolbarNavigation } from './navigation-panel.tsx';

it('shows the HMR status published by the core Browser Runtime', async () => {
	const socket = new EventTarget();
	vi.stubGlobal(
		'WebSocket',
		vi.fn(function () {
			return socket;
		}),
	);
	await import('@ecopages/core/hmr/client/hmr-runtime');
	socket.dispatchEvent(new Event('open'));
	const panel = new EcoDevToolbarNavigation();
	document.body.append(panel);
	try {
		await vi.waitFor(() => {
			const label = Array.from(panel.querySelectorAll('dt')).find((element) => element.textContent === 'HMR');
			expect(label?.nextElementSibling?.textContent).toBe('connected');
		});
	} finally {
		panel.remove();
		vi.useFakeTimers();
		socket.dispatchEvent(new Event('close'));
		vi.useRealTimers();
	}
});
