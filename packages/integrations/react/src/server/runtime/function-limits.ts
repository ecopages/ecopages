/** What holds for every call, as plain data so a production start can read it. */
export type ServerFunctionsOptions = {
	/** The largest body a call may send, in bytes. The app's `maxRequestBodySize` still applies. @default 102400 */
	maxBodySize?: number;
	/**
	 * How long a call may take, in milliseconds: its middleware, body and handler, and the answer it streams.
	 * Past it the caller gets a `504`, or an error in the part of a stream still to come. @default 30000
	 */
	timeoutMs?: number;
	/**
	 * The other origins whose pages may call the functions, such as `https://admin.example.com`.
	 *
	 * @remarks
	 * Only the app's own pages may call them by default. The app's `csrf` option does not change that: turned off for a
	 * route that checks its callers another way, it would open every function too. The server sends no CORS headers for
	 * these origins, so add those with middleware or the `headers` option.
	 */
	allowedOrigins?: readonly string[];
};

/** The longest delay a timer takes. A longer one would fire at once. */
const MAX_TIMEOUT_MS = 2 ** 31 - 1;

/**
 * Refuses a limit that would not limit, such as a `timeoutMs` of `Infinity`, which a timer reads as 1 ms.
 *
 * @throws {TypeError} When the config is read, so no build or server starts with it.
 */
export function assertFunctionLimits({ maxBodySize, timeoutMs }: ServerFunctionsOptions = {}): void {
	const assertWhole = (name: string, value: unknown, unit: string, max: number): void => {
		if (value === undefined || (Number.isInteger(value) && Number(value) > 0 && Number(value) <= max)) return;
		throw new TypeError(
			`reactPlugin({ experimental: { serverComponents: { ${name} } } }) needs a whole number of ${unit} from 1 to ${max}, and got ${typeof value === 'string' ? `'${value}'` : String(value)}.`,
		);
	};
	assertWhole('maxBodySize', maxBodySize, 'bytes', Number.MAX_SAFE_INTEGER);
	assertWhole('timeoutMs', timeoutMs, 'milliseconds', MAX_TIMEOUT_MS);
}
