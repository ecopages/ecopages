declare module 'react-server-dom-parcel/client.browser' {
	export function createFromReadableStream<T>(stream: ReadableStream<Uint8Array>, options?: object): PromiseLike<T>;
}

declare module 'react-server-dom-parcel/client.node' {
	export function createFromNodeStream<T>(stream: NodeJS.ReadableStream, options?: object): PromiseLike<T>;
}

declare module 'react-server-dom-parcel/server.node' {
	export function renderToPipeableStream(
		model: unknown,
		options?: { onError?: (error: unknown) => string | undefined },
	): { pipe<T extends NodeJS.WritableStream>(destination: T): T; abort(reason?: unknown): void };
}
