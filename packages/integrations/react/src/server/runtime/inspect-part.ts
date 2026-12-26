/**
 * Finds the browser code in a server component that is sent as HTML only.
 *
 * @remarks
 * Ordinary React makes that HTML. It runs a hook once and leaves a function out without a word, so a clock would stand
 * still and a button would do nothing: only the Flight renderer refuses them, and such a part has no Flight output. So
 * each component is called with hooks that refuse, and the elements it returns are read on their way to React. That
 * covers what no build can read, such as spread props, the components of an installed package, and a branch that only
 * some requests take.
 *
 * @module
 */

import { Logger } from '@ecopages/logger';
import * as React from 'react';
import {
	forwardRef,
	isValidElement,
	Suspense,
	type ComponentType,
	type ElementType,
	type ReactElement,
	type ReactNode,
	type Ref,
} from 'react';
import { jsx } from 'react/jsx-runtime';
import type { EcoComponent } from '@ecopages/core';
import type { DeclaredIdentity } from '../types.ts';
import { explainBrowserCode } from './browser-code-message.ts';
import { runInsideHtmlPart } from './inside-flight.ts';

type Props = Record<string, unknown>;
type Report = (component: string, problem: string) => void;
type ForwardRefRender = (props: Props, ref: Ref<unknown>) => ReactNode;

const CLIENT_REFERENCE = Symbol.for('react.client.reference');
const MEMO = Symbol.for('react.memo');
const FORWARD_REF = Symbol.for('react.forward_ref');
const LAZY = Symbol.for('react.lazy');
const CONTEXTS: unknown[] = [Symbol.for('react.context'), Symbol.for('react.consumer')];

let mode: 'refuse' | 'log' = 'refuse';
const appLogger = new Logger('[ReactServer]');
const logged = new Set<string>();

/** What browser code does: a build and development `refuse` the page, and a production server logs it once. */
export function inspectServerParts(next: typeof mode): void {
	mode = next;
}

type PartInspector = { subject: string; report: Report; components: WeakMap<object, ComponentType<Props> | false> };

/** One inspector for each part, so the reader of a component is made once and not at every render. */
const inspectors = new WeakMap<DeclaredIdentity, PartInspector>();

function createInspector({ name, file }: DeclaredIdentity): PartInspector {
	return {
		subject: `${name} (${file})`,
		components: new WeakMap(),
		report(component, problem) {
			const message = `${explainBrowserCode(component, problem)} (${name} in ${file})`;
			if (mode === 'refuse') throw new Error(message);
			if (logged.has(message)) return;
			logged.add(message);
			appLogger.error(`A page was sent with a part that does nothing in the browser. ${message}`);
		},
	};
}

const inspectsItself = new WeakSet<object>();

/** Marks the component of a part, so a part inside another is read once. */
export function markInspected<TComponent extends object>(component: TComponent): TComponent {
	inspectsItself.add(component);
	return component;
}

/** `node` with each component in it read as React renders it. A handler is reported with the component that has it. */
export function inspectPart(node: ReactNode, identity: DeclaredIdentity): ReactNode {
	let inspector = inspectors.get(identity);
	if (!inspector) inspectors.set(identity, (inspector = createInspector(identity)));
	return inspect(node, identity.name, inspector);
}

type Dispatcher = Record<string, unknown>;

/**
 * Where React keeps the hooks of the component it calls.
 *
 * @remarks
 * An internal of React, read because it has no public way to refuse a hook. This package needs the exact version of
 * React its Flight packages are made for, and a test fails when the field moves.
 */
const { __CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: internals } = React as unknown as {
	__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: { H: Dispatcher | null };
};

let calling: { name: string; inspector: PartInspector; hooks: Dispatcher } | undefined;

/** The hooks of a server component: each is reported, and then does what it does in an HTML render. */
const refusingHooks: Dispatcher = new Proxy(
	{},
	{
		get(_target, hook) {
			const { name, inspector, hooks } = calling!;
			if (typeof hook === 'string' && /^use(?:[A-Z]|$)/.test(hook) && hook !== 'useMemoCache') {
				inspector.report(name, `${hook}()`);
			}
			return hooks[hook as string];
		},
	},
);

/**
 * Calls a component as part of the server component, with {@link refusingHooks} in place, and gives React its own back
 * before anything else runs.
 */
function callComponent<TOutput>(name: string, inspector: PartInspector, call: () => TOutput): TOutput {
	const callInPart = () => runInsideHtmlPart(inspector.subject, call);
	const hooks = internals.H;
	if (!hooks) return callInPart();
	const outer = calling;
	calling = { name, inspector, hooks };
	internals.H = refusingHooks;
	try {
		return callInPart();
	} finally {
		internals.H = hooks;
		calling = outer;
	}
}

function inspect(node: ReactNode, component: string, inspector: PartInspector): ReactNode {
	if (typeof node !== 'object' || node === null) return node;
	if (Array.isArray(node)) return inspectList(node, component, inspector);
	if (node instanceof Promise) return node.then((value: ReactNode) => inspect(value, component, inspector));
	if (!isValidElement(node)) return node;

	const { type, props, key } = node as ReactElement<Props>;
	if (typeof type === 'string') {
		reportBrowserProps(type, props, component, inspector);
	} else {
		const inspected = findInspected(type, component, inspector);
		if (inspected) return jsx(inspected, props, key ?? undefined);
	}
	const children = inspect(props.children as ReactNode, component, inspector);
	const fallback = type === Suspense ? inspect(props.fallback as ReactNode, component, inspector) : props.fallback;
	if (children === props.children && fallback === props.fallback) return node;
	return jsx(
		type as ElementType,
		type === Suspense ? { ...props, children, fallback } : { ...props, children },
		key ?? undefined,
	);
}

function reportBrowserProps(tag: string, props: Props, component: string, inspector: PartInspector): void {
	for (const prop in props) {
		const isRef = prop === 'ref' && props[prop] !== null && props[prop] !== undefined;
		if (isRef || (typeof props[prop] === 'function' && prop !== 'children')) {
			inspector.report(component, `${prop} on <${tag}>`);
		}
	}
}

function inspectList(nodes: readonly ReactNode[], component: string, inspector: PartInspector): ReactNode {
	let changed: ReactNode[] | undefined;
	for (let index = 0; index < nodes.length; index += 1) {
		const inspected = inspect(nodes[index], component, inspector);
		if (inspected !== nodes[index]) (changed ??= [...nodes])[index] = inspected;
	}
	return changed ?? (nodes as ReactNode[]);
}

function findInspected(type: object | symbol, parent: string, inspector: PartInspector): ComponentType<Props> | false {
	if (typeof type === 'symbol') return false;
	let inspected = inspector.components.get(type);
	if (inspected === undefined) {
		inspected = inspectComponent(type, parent, inspector);
		inspector.components.set(type, inspected);
	}
	return inspected;
}

/** A component that reads what `type` returns, or `false` for one that runs in the browser too or is no function. */
function inspectComponent(type: object, parent: string, inspector: PartInspector): ComponentType<Props> | false {
	const { $$typeof: mark, type: inner, render } = type as { $$typeof?: symbol; type?: object; render?: unknown };
	if (mark === CLIENT_REFERENCE || inspectsItself.has(type)) return false;
	if (mark === MEMO) return inspectComponent(inner!, nameOf(type) ?? parent, inspector);
	if (mark === LAZY) return inspectLazy(type as LazyComponent, parent, inspector);
	if (CONTEXTS.includes(mark)) {
		inspector.report(parent, 'a context');
		return false;
	}
	if (mark === FORWARD_REF && typeof render === 'function') {
		const name = nameOf(type) ?? nameOf(render) ?? parent;
		return forwardRef<unknown, Props>((props, ref) =>
			inspect(
				callComponent(name, inspector, () => (render as ForwardRefRender)(props, ref)),
				name,
				inspector,
			),
		) as ComponentType<Props>;
	}
	if (typeof type !== 'function') return false;
	const name = nameOf(type) ?? parent;
	if (type.prototype?.isReactComponent) {
		inspector.report(name, 'a class');
		return false;
	}
	return (props) =>
		inspect(
			callComponent(name, inspector, () => (type as (props: Props) => ReactNode)(props)),
			name,
			inspector,
		);
}

type LazyComponent = { _init: (payload: unknown) => object; _payload: unknown };

/** `_init` throws the promise of a component still on its way, and React waits for it. */
function inspectLazy({ _init, _payload }: LazyComponent, parent: string, inspector: PartInspector) {
	return (props: Props): ReactNode => {
		const component = _init(_payload);
		return jsx((findInspected(component, parent, inspector) || component) as ElementType, props);
	};
}

const nameOf = (component: unknown): string | undefined => {
	const { displayName, name, config } = component as { displayName?: string; name?: string } & Pick<
		EcoComponent,
		'config'
	>;
	return displayName || config?.identity?.file || name || undefined;
};
