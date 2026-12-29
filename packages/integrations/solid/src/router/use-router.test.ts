import { flush } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setActiveNavigate, setNavigating } from './router-state.ts';
import { useRouter } from './use-router.ts';
import { useRouter as useServerRouter } from './use-router-server.ts';

describe('useRouter', () => {
	afterEach(() => setActiveNavigate(undefined));

	it('gives the navigate function of the router that runs, and whether it navigates', async () => {
		const navigate = vi.fn(async () => {});
		setActiveNavigate(navigate);
		const router = useRouter();

		await router.navigate('/next', { replace: true });

		expect(navigate).toHaveBeenCalledWith('/next', { replace: true });
		expect(router.isNavigating()).toBe(false);
		setNavigating(true);
		flush();
		expect(router.isNavigating()).toBe(true);
		setNavigating(false);
		flush();
		expect(router.isNavigating()).toBe(false);
	});

	it('says what is wrong where no client router runs', () => {
		expect(() => useRouter()).toThrow('useRouter() found no client router');
	});

	it('renders on the server, where nothing navigates', () => {
		const router = useServerRouter();

		expect(router.isNavigating()).toBe(false);
		expect(() => router.navigate('/next')).toThrow(
			"useRouter().navigate('/next') was called during server rendering",
		);
	});
});
