import type { GetPaths, PageBuildContext } from './contracts.ts';

/**
 * Brand on the result of `eco.file()`.
 *
 * @remarks
 * Registered with `Symbol.for`, so a Generated File module and the core that reads it agree on the brand whichever
 * graph loaded each.
 */
export const GENERATED_FILE = Symbol.for('ecopages.generated-file');

/** A value `JSON.stringify` writes as it is: what a `.json` Generated File's `content` may return besides text and bytes. */
export type JsonValue =
	string | number | boolean | null | readonly JsonValue[] | { readonly [key: string]: JsonValue | undefined };

/**
 * What a Generated File's `content` receives: build-time facts only.
 *
 * @remarks
 * The build-time context a Page's `props` receives, without `runtimeOrigin`: `params` is `{}` for an exact route.
 * There is no request: the build writes the file once per listed path, and a static host serves those bytes for
 * every request, so a query string, a header or a cookie could never change them.
 */
export type GeneratedFileContext = Readonly<Pick<PageBuildContext, 'params' | 'appConfig'>>;

/**
 * What `content` returns: text, written as UTF-8, bytes, or, on a `.json` route, a {@link JsonValue} the build
 * serialises.
 *
 * @remarks
 * Never a `Response`: a static host keeps only the bytes and the extension, so a status or a header could not reach
 * a client.
 */
export type GeneratedFileContent = string | Uint8Array | JsonValue;

export type GeneratedFileOptions = {
	/** The Params the route is written for, with the contract of a Page's `paths`. An exact route omits it. */
	paths?: GetPaths;
	content: (context: GeneratedFileContext) => GeneratedFileContent | Promise<GeneratedFileContent>;
};

/** The default export of a `<name>.<ext>.file.ts` route file, built with `eco.file()`. */
export type GeneratedFile = Readonly<GeneratedFileOptions> & { readonly [GENERATED_FILE]: true };

export function isGeneratedFile(value: unknown): value is GeneratedFile {
	return (
		typeof value === 'object' &&
		value !== null &&
		(value as GeneratedFile)[GENERATED_FILE] === true &&
		typeof (value as GeneratedFile).content === 'function'
	);
}

/**
 * Declares a Generated File.
 *
 * @throws When `content` is not a function, or `paths` is given and is not one.
 */
export function createGeneratedFile(options: GeneratedFileOptions): GeneratedFile {
	if (typeof options?.content !== 'function') {
		throw new TypeError('[ecopages] eco.file() needs a content function that returns the file.');
	}
	if (options.paths !== undefined && typeof options.paths !== 'function') {
		throw new TypeError('[ecopages] eco.file() paths must be a function that lists the Params to write.');
	}
	return Object.freeze({ [GENERATED_FILE]: true as const, paths: options.paths, content: options.content });
}
