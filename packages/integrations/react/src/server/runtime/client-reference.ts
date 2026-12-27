/**
 * The client components React finds behind the references in Flight output, by the id the build gives their module.
 *
 * @remarks
 * Each side registers the components it renders with: those of the browser, and those that make HTML on the server. The
 * fields of a reference, and the global through which React asks for a module, are those of `react-server-dom-parcel`.
 *
 * @module
 */

import type { FunctionComponent } from 'react';

type ClientExports = Record<string, unknown>;

/**
 * The client modules by id: all exports of a `'use client'` module, or the islands parts named of any other.
 *
 * @remarks
 * A file is in one of them. An edit in development can move it to the other.
 */
const modules = new Map<string, ClientExports>();
const islands = new Map<string, ClientExports>();

type ModuleRequire = ((id: string) => unknown) & { load: (url: string) => Promise<never>; meta: { publicUrl: string } };

/** Gives React's Flight client the modules registered here. The Flight entry of each side calls it once. */
export function installModuleRequire(): void {
	const requireModule: ModuleRequire = Object.assign(
		(id: string) => {
			const module = readClientModule(id);
			if (!module) throw new Error(`[ecopages] No client module is registered as "${id}".`);
			return module;
		},
		{
			load: (url: string) => Promise.reject(new Error(`[ecopages] React asked to load "${url}".`)),
			meta: { publicUrl: '/' },
		},
	);
	(globalThis as { parcelRequire?: ModuleRequire }).parcelRequire = requireModule;
}

/**
 * Registers the exports of a `'use client'` module that the stub or the stand-in of a part imports.
 *
 * @remarks
 * They are read when a reference renders: the module may import the function that renders it, and then has not run yet.
 */
export function registerClientModule(id: string, exports: ClientExports): void {
	modules.set(id, exports);
	islands.delete(id);
}

/** Registers islands of one module, as getters for the same reason. Two parts may use other islands of it. */
export function registerIslands(id: string, exports: ClientExports): void {
	modules.delete(id);
	const known = islands.get(id) ?? {};
	islands.set(id, Object.defineProperties(known, Object.getOwnPropertyDescriptors(exports)));
}

/**
 * The exports of a client module, as React reads them.
 *
 * @remarks
 * The default of a CommonJS module is its `exports` or, when that says it was an ES module, the `default` in it. A
 * bundler and a runtime tell the two apart by other rules, and both may miss some of its names, such as a part that
 * hangs on the component a module's `exports` is. A module without a default is no CommonJS module and is read as it
 * is: React reads one per component of a page, and a component library has hundreds of exports to copy.
 */
function readClientModule(id: string): ClientExports | undefined {
	const exports = modules.get(id);
	if (!exports) return islands.get(id);
	if (!('default' in exports)) return exports;
	const main = exports.default as (ClientExports & { __esModule?: boolean }) | undefined;
	return { ...main, ...exports, default: main?.__esModule ? main.default : main };
}

/**
 * The config of a client Component, which its reference carries.
 *
 * @remarks
 * The Dependencies of an island belong to the Page like those of any Component, and collection finds them through the
 * server components that hold its reference.
 */
export const getClientConfig = (id: string, name: string): unknown =>
	(readClientModule(id)?.[name] as { config?: unknown } | undefined)?.config;

/** What Flight output names in place of the component `name` of a module this package registers itself. */
export function createClientReference<TProps>(id: string, name: string): FunctionComponent<TProps> {
	const reference = () => {
		throw new Error(`[ecopages] ${name} renders in the browser, not in a server component.`);
	};
	return Object.defineProperties(reference, {
		$$typeof: { value: Symbol.for('react.client.reference') },
		$$id: { value: id },
		$$name: { value: name },
		$$bundles: { value: [] },
		$$importMap: { value: null },
	});
}
