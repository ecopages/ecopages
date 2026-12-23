/** The reason of a request's or a render's aborted signal when the client went away before the response was finished. */
export class ClientDisconnectedError extends Error {
	override readonly name = 'ClientDisconnectedError';

	constructor() {
		super('The client disconnected before the response was finished.');
	}
}
