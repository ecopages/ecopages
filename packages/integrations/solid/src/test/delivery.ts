import type { RenderDelivery } from '@ecopages/core/integration';
import { vi } from 'vitest';

/** A delivery whose time limit and visitor the test controls. */
export function createDelivery({ streams = false, nonce }: { streams?: boolean; nonce?: string } = {}) {
	const limit = new AbortController();
	const client = new AbortController();
	const readSignal = vi.fn(() => limit.signal);
	const onError = vi.fn();
	const delivery: RenderDelivery = {
		renderId: 'eco-1',
		streams,
		nonce,
		get signal() {
			return readSignal();
		},
		clientSignal: client.signal,
		onError,
	};
	return { delivery, limit, client, readSignal, onError };
}
