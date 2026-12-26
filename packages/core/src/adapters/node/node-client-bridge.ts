import type { ClientBridgeEvent } from '../../types/contracts.ts';
import { ClientBridge } from '../shared/hmr/client-bridge.ts';

/** What the bridge uses of a WebSocket. The published types of core must not name `ws`, which ships without types. */
export type BridgeSocket = {
	readonly readyState: number;
	send(data: string): void;
};

export class NodeClientBridge extends ClientBridge {
	private subscribers = new Set<BridgeSocket>();

	subscribe(ws: BridgeSocket): void {
		this.subscribers.add(ws);
	}

	unsubscribe(ws: BridgeSocket): void {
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
