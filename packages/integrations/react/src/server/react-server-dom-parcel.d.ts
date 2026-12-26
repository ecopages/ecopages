declare module 'react-server-dom-parcel/client.browser' {
	export function createFromReadableStream<T>(stream: ReadableStream<Uint8Array>, options?: object): Promise<T>;
}

declare module 'react-server-dom-parcel/client.node' {
	export function createFromNodeStream<T>(stream: NodeJS.ReadableStream, options?: object): Promise<T>;
}
