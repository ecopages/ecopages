/// <reference path="./env.d.ts" />

function getBrowserRuntimeMode(): string | undefined {
	return import.meta.env.NODE_ENV ?? import.meta.env.MODE;
}

/** Reports whether the current browser bundle was built in development mode. */
export function isDevelopmentRuntime(): boolean {
	return getBrowserRuntimeMode() === 'development';
}

/** Reports whether the current browser bundle was built in production mode. */
export function isProductionRuntime(): boolean {
	return getBrowserRuntimeMode() === 'production';
}

/**
 * Whether the current browser bundle was built in production mode.
 *
 * @remarks
 * A constant, not a function: every browser build defines `process.env.NODE_ENV`, and the bundler inlines the
 * constant where it is read, so it drops a branch the constant rules out from a production build. Code that only
 * development needs goes behind it. A dynamic `import()` in such a branch still gets its chunk, since the bundler
 * splits chunks before it inlines the constant across modules, so a dev-only module is better linked only in
 * development, as `@ecopages/react/page-hmr-setup` is. It reads `process.env`, not the environment of
 * `import.meta` the helpers above read, because the server also evaluates this module, through
 * `@ecopages/core/client`, and only `process.env` exists in Node.
 */
export const IS_PRODUCTION_BUILD: boolean = process.env.NODE_ENV === 'production';
