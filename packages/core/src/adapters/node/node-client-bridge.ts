import type { ClientBridgeEvent } from '../../types/contracts.ts';
import { ClientBridge } from '../shared/hmr/client-bridge.ts';

/** A browser connected to the hot-update socket. */
export type HmrSubscriber = {
	readonly readyState: number;
	send(payload: string): void;
};

export class NodeClientBridge extends ClientBridge {
	private subscribers = new Set<HmrSubscriber>();

	subscribe(ws: HmrSubscriber): void {
		this.subscribers.add(ws);
	}

	unsubscribe(ws: HmrSubscriber): void {
		this.subscribers.delete(ws);
	}

	broadcast(event: ClientBridgeEvent): void {
		const payload = JSON.stringify(event);
		for (const ws of this.subscribers) {
			if (ws.readyState === 1) {
				ws.send(payload);
			}
		}
	}

	get subscriberCount(): number {
		return this.subscribers.size;
	}

	/** Call this when the dev server is shutting down. */
	destroy(): void {
		this.subscribers.clear();
	}

	[Symbol.dispose]() {
		this.destroy();
	}
}
