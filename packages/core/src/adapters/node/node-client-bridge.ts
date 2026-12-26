import type { ClientBridgeEvent } from '../../types/contracts.ts';
import type { SourceRelativeStylesheetDirs } from '../../assets/asset-processing-service/processors/stylesheet/source-relative-stylesheet.ts';
import { ClientBridge } from '../shared/hmr/client-bridge.ts';

const HEARTBEAT_INTERVAL_MS = 30_000;

/** What the bridge uses of a WebSocket. The published types of core must not name `ws`, which ships without types. */
export type BridgeSocket = {
	readonly readyState: number;
	ping(): void;
	send(data: string): void;
};

export class NodeClientBridge extends ClientBridge {
	private subscribers = new Set<BridgeSocket>();
	private heartbeatTimer: ReturnType<typeof setInterval> | null = null;

	constructor(stylesheetDirs: SourceRelativeStylesheetDirs) {
		super(stylesheetDirs);
		this.heartbeatTimer = setInterval(() => this.sweep(), HEARTBEAT_INTERVAL_MS);
		/* Allow the process to exit even if the timer is still active */
		this.heartbeatTimer.unref?.();
	}

	/**
	 * Pings all open subscribers and removes any that are no longer in OPEN state.
	 * This prevents a slow memory leak caused by zombie connections that never
	 * send a close event (e.g. abruptly killed browsers, orphaned tabs, network drops).
	 */
	private sweep(): void {
		for (const ws of this.subscribers) {
			if (ws.readyState !== 1 /* OPEN */) {
				this.subscribers.delete(ws);
				continue;
			}
			ws.ping();
		}
	}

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

	/**
	 * Stops the heartbeat timer and clears all subscribers.
	 * Call this when the dev server is shutting down.
	 */
	destroy(): void {
		if (this.heartbeatTimer !== null) {
			clearInterval(this.heartbeatTimer);
			this.heartbeatTimer = null;
		}
		this.subscribers.clear();
	}

	[Symbol.dispose]() {
		this.destroy();
	}
}
