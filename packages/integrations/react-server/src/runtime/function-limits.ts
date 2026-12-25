import type { ServerFunctionsOptions } from './endpoint.ts';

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
			`serverComponents({ functions: { ${name} } }) needs a whole number of ${unit} from 1 to ${max}, and got ${typeof value === 'string' ? `'${value}'` : String(value)}.`,
		);
	};
	assertWhole('maxBodySize', maxBodySize, 'bytes', Number.MAX_SAFE_INTEGER);
	assertWhole('timeoutMs', timeoutMs, 'milliseconds', MAX_TIMEOUT_MS);
}
