/**
 * Fails on a size limit option that is not a number of bytes above 0 (`Infinity` is allowed). `undefined` passes.
 *
 * @param option - The option's name, as the error names it.
 */
export function assertByteLimit(option: string, size: unknown): void {
	if (size === undefined || (typeof size === 'number' && size > 0)) return;
	throw new Error(
		`Invalid "${option}" option ${String(size)}: use a number of bytes above 0, or Infinity for no limit.`,
	);
}
