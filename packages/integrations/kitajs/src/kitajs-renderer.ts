/**
 * This module contains the Kita.js renderer
 * @module
 */

import type { EcoFunctionComponent, EcoPagesElement } from '@ecopages/core';
import {
	awaitForeignChildren,
	createIntegrationRenderer,
	type ComponentRenderInput,
	type ComponentRenderResult,
	type IntegrationRendererHooks,
} from '@ecopages/core/integration';
import { type Children, contentsToString } from '@kitajs/html';
import { KITAJS_PLUGIN_NAME } from './kitajs.constants.ts';
import { KitaSuspenseScope } from './suspense-scope.ts';

/** Whether Kita renders `value` as text, so `contentsToString` can join it without waiting. */
function isKitaText(value: unknown): value is Children {
	if (Array.isArray(value)) return value.every(isKitaText);
	return value === null || ['string', 'number', 'bigint', 'boolean', 'undefined'].includes(typeof value);
}

/**
 * The markup of the children passed to a Foreign Child, or `undefined` for children to pass on as they are.
 *
 * @remarks
 * Kita passes several JSX children as an array of markup, which another Integration would treat as plain text. An
 * array with any other item stays as it is, with any boundary in it unrevealed.
 */
function toQueuedMarkup(children: unknown): string | undefined {
	if (Array.isArray(children)) return isKitaText(children) ? String(contentsToString([children])) : undefined;
	if (typeof children === 'string') return children;
	const outerHTML = (children as { outerHTML?: unknown } | undefined)?.outerHTML;
	return typeof outerHTML === 'string' ? outerHTML : undefined;
}

/** The hooks that make Kita stream, and place content in the children passed to a Foreign Child. */
export const kitaRendererHooks: IntegrationRendererHooks = {
	streamComponent: async (input, delivery) => {
		const component = input.component as unknown as EcoFunctionComponent<Record<string, unknown>, string>;
		const props = input.children === undefined ? input.props : { ...input.props, children: input.children };
		const scope = new KitaSuspenseScope(delivery);
		const shell = await scope.render(() => component(props));
		return {
			shell,
			frames: scope.stream(shell),
			canAttachAttributes: true,
			integrationName: KITAJS_PLUGIN_NAME,
		};
	},
	normalizeForeignChildProps: awaitForeignChildren,
	renderQueuedChildren: async (children, _runtimeContext, resolveTokens) => {
		const markup = toQueuedMarkup(children);
		if (markup === undefined) return { children };

		const placed = KitaSuspenseScope.current().reduce((html, scope) => scope.placeQueuedChildren(html), markup);
		return { html: await resolveTokens(placed) };
	},
};

/**
 * A renderer for the Kita.js integration, backed by core's shared route pipeline.
 *
 * @remarks
 * Every render opens its own {@link KitaSuspenseScope}, so `AutoSuspense` works in a Page, a Layout, the Html
 * template and a Component. Finished renders are wrapped here and not in a `renderComponent` hook, which would
 * replace core's handling of `children`. The scope does the waiting, so it can stop reading its request, and core
 * is given no `delivery` to wait a second time.
 */
export class KitaRenderer extends createIntegrationRenderer<EcoPagesElement>(KITAJS_PLUGIN_NAME, kitaRendererHooks) {
	protected override async renderStringComponentWithSerializedChildren(
		input: ComponentRenderInput,
		component: (props: Record<string, unknown>) => Promise<EcoPagesElement> | EcoPagesElement,
	): Promise<ComponentRenderResult> {
		const scope = new KitaSuspenseScope(input.delivery);
		const withoutDelivery = { ...input, delivery: undefined };
		const result = await scope.render(() =>
			super.renderStringComponentWithSerializedChildren(withoutDelivery, component),
		);
		return { ...result, html: await scope.finish(result.html) };
	}
}
