/**
 * React component SSR helpers: component HTML, foreign-subtree HTML, island attributes.
 */
import type { EcoComponent, EcoPagesElement } from '@ecopages/core';
import type { ComponentRenderInput, RenderDelivery } from '@ecopages/core/integration';
import type { IntegrationRenderer } from '@ecopages/core/integration';
import type { ReactElement, ReactNode } from 'react';
import { isValidElement } from 'react';
import { asReactComponent, type SerializableProps } from './component-ownership.ts';
import { ReactRenderError } from './errors.ts';
import type { LayoutRenderTracker } from './layout-render-tracker.ts';
import type { ReactRuntimeModules } from './react-runtime.ts';
import { getForeignSubtreeKey, renderForeignSubtreeBoundary } from '../hydration/foreign-subtree.ts';

export type ReactForeignSubtreeResolutionContext = {
	rendererCache: Map<string, IntegrationRenderer<any>>;
	componentInstanceScope?: string;
	nextForeignSubtreeId: number;
	queuedResolutions: Array<{
		token: string;
		component: EcoComponent;
		props: Record<string, unknown>;
		componentInstanceId: string;
	}>;
	rawChildrenToken?: string;
	rawChildrenHtml?: string;
	/** The delivery of the render, for the React children of Foreign Subtrees in it. */
	delivery?: RenderDelivery;
	/** How many times React children of Foreign Subtrees rendered so far, which tells their ids apart. */
	renderedChildrenCount?: number;
	/** The tracker of the composed Page, when this is its render. */
	renderTracker?: LayoutRenderTracker;
};

/**
 * Renders a non-React layout or HTML template and enforces that mixed shells
 * return serialized HTML.
 */
export async function renderNonReactShellComponent<P extends SerializableProps>(
	Component: (props: P) => EcoPagesElement | Promise<EcoPagesElement>,
	props: P,
	label: 'Layout' | 'HtmlTemplate' | 'Component',
): Promise<string> {
	const output = await Component(props);
	if (typeof output === 'string') {
		return output;
	}

	throw new ReactRenderError(`${label} must return a string when used as a mixed shell for React pages.`);
}

/**
 * Creates the element of one React component while preserving already-resolved child HTML.
 *
 * @remarks
 * When nested foreign-subtree resolution has already produced child HTML, the child
 * payload must remain raw SSR output rather than a React string child, otherwise
 * React would escape it. The element holds a unique token instead, and `restoreChildren`
 * swaps that token back to the resolved HTML in what React rendered.
 */
export function createComponentTree(options: {
	input: ComponentRenderInput;
	runtimeContext?: ReactForeignSubtreeResolutionContext;
	react: ReactRuntimeModules['react'];
}): { element: ReactElement; restoreChildren: (html: string) => string } {
	const { input, runtimeContext, react } = options;
	const component = asReactComponent(input.component);
	if (input.children === undefined || isValidElement(input.children)) {
		const children = input.children === undefined ? [] : [input.children];
		return { element: react.createElement(component, input.props, ...children), restoreChildren: (html) => html };
	}

	const resolvedChildHtml = typeof input.children === 'string' ? input.children : String(input.children ?? '');
	const rawChildrenToken = `__ECO_RAW_HTML_CHILD_${input.integrationContext?.componentInstanceId ?? 'component'}__`;
	if (runtimeContext) {
		runtimeContext.rawChildrenToken = rawChildrenToken;
		runtimeContext.rawChildrenHtml = resolvedChildHtml;
	}
	return {
		element: react.createElement(component, input.props, rawChildrenToken),
		restoreChildren: (html) => html.split(rawChildrenToken).join(resolvedChildHtml),
	};
}

export function toReactNode(children: unknown, integrationName: string): ReactNode {
	if (
		children === null ||
		typeof children === 'string' ||
		typeof children === 'number' ||
		typeof children === 'boolean' ||
		isValidElement(children) ||
		Array.isArray(children)
	) {
		return children;
	}

	throw new TypeError(`[ecopages] ${integrationName} renderer expected a React node child.`);
}

/**
 * Restores raw child HTML placeholders stored on the foreign-subtree runtime context.
 *
 * @remarks
 * Queued foreign-subtree resolution may render children through a fragment path before
 * nested integration tokens are resolved. React must never see resolved child HTML as a
 * normal string child or it would escape it.
 */
export function restoreRuntimeChildHtml(
	html: string,
	runtimeContext: ReactForeignSubtreeResolutionContext | undefined,
): string {
	if (!runtimeContext?.rawChildrenToken || runtimeContext.rawChildrenHtml === undefined) {
		return html;
	}

	return html.split(runtimeContext.rawChildrenToken).join(runtimeContext.rawChildrenHtml);
}

/**
 * Wraps each Foreign Subtree token React rendered in `html` in the boundary element hydration keeps.
 *
 * @remarks
 * Run it before the tokens are resolved. Only tokens of this tree are present: those queued while rendering a
 * Foreign Subtree's own children end up inside that subtree's HTML, which the browser keeps whole. A token before
 * `<body` stays unwrapped, since a custom element in the document head ends it. An explicit view rendered with
 * `partial` reaches this when it renders the document itself: nothing names it as the Html template.
 */
export function wrapForeignSubtreeTokens(
	html: string,
	runtimeContext: ReactForeignSubtreeResolutionContext | undefined,
): string {
	let wrappedHtml = html;
	for (const { token, component, props } of runtimeContext?.queuedResolutions ?? []) {
		const tokenIndex = wrappedHtml.indexOf(token);
		const bodyIndex = wrappedHtml.indexOf('<body');
		if (tokenIndex < 0 || (bodyIndex >= 0 && tokenIndex < bodyIndex)) continue;
		wrappedHtml = wrappedHtml
			.split(token)
			.join(renderForeignSubtreeBoundary(getForeignSubtreeKey(component, props), token));
	}
	return wrappedHtml;
}

/**
 * Replaces each Foreign Subtree token in `html` with `replacement`, to inspect the shape of the tree before the
 * tokens resolve.
 *
 * @remarks
 * A token is text until it resolves, so a root-level Foreign Subtree would hide a single root. The boundary or the
 * owner's element takes its place, hence the caller passes an element.
 */
export function replaceForeignSubtreeTokens(
	html: string,
	runtimeContext: ReactForeignSubtreeResolutionContext | undefined,
	replacement: string,
): string {
	let replaced = html;
	for (const { token } of runtimeContext?.queuedResolutions ?? []) {
		replaced = replaced.split(token).join(replacement);
	}
	return replaced;
}
