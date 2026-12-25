/**
 * The client components a server part can hold, by the id the build gives their module.
 *
 * @remarks
 * On the server the same function has two readings: ordinary React calls it to make HTML, and the Flight renderer sees
 * the mark and writes a reference. So an app has one server graph, and every module in it one instance. The names of the
 * marks, and the global through which React asks for a module, are those of `react-server-dom-parcel`.
 *
 * @module
 */

import { createElement, type ComponentType } from 'react';
import { assertTextProps } from './text-props.ts';

const CLIENT_REFERENCE = Symbol.for('react.client.reference');

const modules = new Map<string, Record<string, unknown>>();

type ModuleRequire = ((id: string) => unknown) & { load: (url: string) => Promise<never>; meta: { publicUrl: string } };

/** Gives React's Flight client the modules registered here. The Flight entry of each side calls it once. */
export function installModuleRequire(): void {
	const requireModule: ModuleRequire = Object.assign(
		(id: string) => {
			const module = modules.get(id);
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

/** The browser half: the stub of a part registers what it imports, and two parts may use other islands of one file. */
export function registerClientModule(id: string, module: Record<string, unknown>): void {
	modules.set(id, { ...modules.get(id), ...module });
}

/**
 * The server half: marks an export of a client module as a reference and registers it.
 *
 * @remarks
 * A `memo()` or `forwardRef()` result already uses the property React reads the mark from, and a component of a library
 * may carry the mark of another module, so both are wrapped.
 */
export function markClientReference<T>(value: T, id: string, name: string): T {
	const isComponentObject = typeof value === 'object' && value !== null && '$$typeof' in value;
	if (typeof value !== 'function' && !isComponentObject) return value;
	const reference = isMarkedAs(value, id, name) ? value : mark(value as ComponentType, id, name);
	const module = modules.get(id) ?? {};
	module[name] = checkProps(reference as object, name);
	modules.set(id, module);
	return reference as T;
}

/**
 * What the HTML of a part renders for the reference: the component itself, once its props are checked.
 *
 * @remarks
 * Props are read here because this is the first place that has them by name after Flight wrote them. A module may
 * export functions that are no components, and those take any argument.
 *
 * Only the registry holds the proxy, one for each export, and only a server render reads it. What app code imports, and
 * the component the browser hydrates, are the author's own, so their identity and static members stay as they are.
 */
function checkProps(reference: object, name: string): object {
	const isComponent = typeof reference === 'function' && (name === 'default' || /^[A-Z]/.test(name));
	if (!isComponent) return reference;
	return new Proxy(reference as (...values: unknown[]) => unknown, {
		apply(component, self, values) {
			assertTextProps(name, values[0]);
			return Reflect.apply(component, self, values);
		},
		construct(component, values, target) {
			assertTextProps(name, values[0]);
			return Reflect.construct(component, values, target);
		},
	});
}

const isMarkedAs = (value: object, id: string, name: string): boolean =>
	(value as { $$id?: string }).$$id === id && (value as { $$name?: string }).$$name === name;

function mark(component: ComponentType, id: string, name: string): object {
	const isTaken = typeof component !== 'function' || '$$id' in component;
	const reference = isTaken ? (props: object) => createElement(component, props) : component;
	return Object.defineProperties(reference, {
		$$typeof: { value: CLIENT_REFERENCE },
		$$id: { value: id },
		$$name: { value: name },
		$$bundles: { value: [] },
		$$importMap: { value: null },
	});
}
