/**
 * The lazy trigger of a Component that React Flight renders.
 *
 * @remarks
 * Nothing may be stamped on or wrapped around content in a Flight render: the browser renders the same output again, and
 * has no trigger of its own to match. So the content gets a client reference around it. While ordinary React writes the
 * HTML, {@link LazyTriggerHtml} puts the trigger on the content as for any other Component; in the browser,
 * `LazyTrigger` puts it on the element once React has made it.
 *
 * @module
 */

import type { ContentWrapper } from '@ecopages/core/integration';
import * as react from 'react';
import { createElement, type ReactNode } from 'react';
import { addLazyTrigger } from '../../render/first-element.ts';
import { createClientReference } from './client-reference.ts';
import { isInsideFlight } from './inside-flight.ts';
import { LAZY_TRIGGER_MODULE_ID } from './part-context.ts';

/** The wrapper of each trigger a Flight render has met, which the Flight output does not carry: it names a file. */
const wrappers = new Map<string, ContentWrapper>();

/** What the HTML of a part renders for the reference. */
export function LazyTriggerHtml({ triggerId, children }: { triggerId: string; children?: ReactNode }): ReactNode {
	const wrapper = wrappers.get(triggerId);
	if (!wrapper) throw new Error(`[ecopages] This process has no lazy trigger "${triggerId}" of a Flight render.`);
	return addLazyTrigger(react, children, wrapper);
}

const LazyTriggerReference = createClientReference<{ triggerId: string; children?: ReactNode }>(
	LAZY_TRIGGER_MODULE_ID,
	'LazyTrigger',
);

/** How content gets its lazy trigger in a Flight render. */
export function wrapInFlight(content: ReactNode, wrapper: ContentWrapper): ReactNode {
	const triggerId = String(wrapper.attributes['data-eco-trigger']);
	wrappers.set(triggerId, wrapper);
	return createElement(LazyTriggerReference, { triggerId }, content);
}

/** {@link wrapInFlight} for content of a Flight render, and `undefined` for any other content. */
export const wrapInsideFlight = (content: ReactNode, wrapper: ContentWrapper): ReactNode | undefined =>
	isInsideFlight() ? wrapInFlight(content, wrapper) : undefined;
