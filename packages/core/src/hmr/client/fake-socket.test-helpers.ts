/** A `WebSocket` whose events a test sends. */
export class FakeSocket {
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

	emit(type: 'open' | 'close'): void {
		this.listeners.get(type)?.({});
	}
}
