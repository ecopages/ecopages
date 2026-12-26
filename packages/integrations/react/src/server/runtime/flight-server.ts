/// <reference path="../react-server-dom-parcel.d.ts" />

/**
 * The server half of a Flight part: a part that holds client components, takes children or can be refreshed.
 *
 * @remarks
 * The build generates the module that passes the binding in, and only for an app that has such a part, so another app
 * loads neither this module nor React's Flight packages.
 *
 * @module
 */

import { randomUUID } from 'node:crypto';
import { PassThrough, Readable, Writable } from 'node:stream';
import { runWithComponentRenderContext } from '@ecopages/core/integration';
import { getForeignSubtreeKey } from '../../hydration/foreign-subtree.ts';
import { Logger } from '@ecopages/logger';
import { createElement, Fragment, Suspense, use, useId, type FunctionComponent, type ReactNode } from 'react';
import { createFromNodeStream } from 'react-server-dom-parcel/client.node';
import type { DeclaredIdentity, PartContext } from '../types.ts';
import type { CallLifetime } from './endpoint.ts';
import { installModuleRequire, markClientReference } from './client-reference.ts';
import {
	encodeFlightText,
	FLIGHT_CONTENT_TYPE,
	FLIGHT_DATA_TYPE,
	FLIGHT_INDEX_ATTRIBUTE,
	FLIGHT_INSTANCE_ATTRIBUTE,
	FLIGHT_KEY_ATTRIBUTE,
	FLIGHT_LAST_ATTRIBUTE,
} from './flight-data.ts';
import { explainServerError } from './explain-server-error.ts';
import { isInsideFlight, leaveFlight, runInsideFlight } from './inside-flight.ts';
import { wrapInFlight } from './lazy-trigger.ts';
import { refuseForeignComponent } from './foreign-component.ts';
import { assertPartProps } from './part-props.ts';
import { getPartSignal } from './part-signal.ts';
import { PartRefreshContext, PartSlotsContext, Slot, SLOT_MODULE_ID } from './part-context.ts';

const appLogger = new Logger('[ReactServer]');

type FlightRender = { pipe<T extends NodeJS.WritableStream>(destination: T): T; abort(reason?: unknown): void };

/**
 * What the bundled Flight renderer exports.
 *
 * @remarks
 * `createElement` is the one of the renderer's own React. An element made during an HTML render with the app's React
 * names a component of that render as its owner, which the renderer's development build cannot describe.
 */
export type FlightRenderer = {
	renderToPipeableStream(
		model: unknown,
		options?: { onError?: (error: unknown) => string | undefined },
	): FlightRender;
	createElement: typeof createElement;
};

/** What the parts and functions of an app use of a Flight binding. */
export type FlightRuntime = {
	createPart(identity: DeclaredIdentity, render: PartRender): FunctionComponent<Record<string, unknown>>;
	/** Streams `model` to the caller, and ends the call's lifetime with the response, or aborts it when nobody reads on. */
	respond(model: unknown, lifetime: CallLifetime, identity: DeclaredIdentity): Promise<Response>;
	/** The element a refresh renders: the part with slots in place of the children the Page keeps. */
	renderPart(render: PartRender, props: Record<string, unknown>, signal: AbortSignal): ReactNode;
};

const describePart = ({ name, file }: DeclaredIdentity): string => `${name} (${file})`;

export type PartRender = (props: Record<string, unknown>, context: PartContext) => Promise<ReactNode>;

/**
 * The text of a Flight stream, in batches of what arrived together.
 *
 * @remarks
 * Binary data is refused where a prop holds it (`assertTextProps`). What gets past that, such as the value of a promise,
 * ends here, since bytes that are no text would reach the browser as other bytes.
 */
class FlightText extends Writable {
	private readonly decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
	private text = '';
	private failure: Error | undefined;
	private ended = false;
	private wake: (() => void) | undefined;

	/** Adds `chunk`, or at the end, without one, refuses a character that was cut. */
	private decode(chunk?: Buffer): void {
		try {
			this.text += this.decoder.decode(chunk, { stream: chunk !== undefined });
		} catch (cause) {
			this.failure ??= new TypeError(
				'A server component sent binary data, which a page cannot hold. Send a base64 string, or an address the browser loads it from.',
				{ cause },
			);
		}
	}

	override _write(chunk: Buffer, _encoding: BufferEncoding, callback: () => void): void {
		this.decode(chunk);
		this.wake?.();
		callback();
	}

	override _final(callback: () => void): void {
		this.decode();
		this.ended = true;
		this.wake?.();
		callback();
	}

	/** Waits for text or the end, then for the rest of the same turn, so a part with no slow content is one batch. */
	async next(): Promise<{ text: string; last: boolean }> {
		while (!this.text && !this.ended && !this.failure) {
			await new Promise<void>((resolve) => (this.wake = resolve));
		}
		this.wake = undefined;
		await new Promise((resolve) => setImmediate(resolve));
		if (this.failure) throw this.failure;
		const text = this.text;
		this.text = '';
		return { text, last: this.ended };
	}
}

/**
 * Logs an error of a part and gives the browser its digest.
 *
 * @remarks
 * React's production build sends the digest and not the message.
 */
function reportError(error: unknown, part: string | undefined): string {
	const digest = randomUUID().slice(0, 8);
	explainServerError(error, part);
	appLogger.error(`A server part failed (digest ${digest})`, error as Error);
	return digest;
}

export function createFlightRuntime(renderer: FlightRenderer): FlightRuntime {
	installModuleRequire();
	const SlotReference = markClientReference(Slot, SLOT_MODULE_ID, 'Slot');

	const start = (
		model: unknown,
		{
			signal,
			identity,
			hasLeft = () => signal.aborted,
		}: { signal: AbortSignal; identity: DeclaredIdentity; hasLeft?: () => boolean },
	): FlightRender => {
		const render = runInsideFlight(describePart(identity), () =>
			renderer.renderToPipeableStream(model, {
				onError: (error) => (hasLeft() ? undefined : reportError(error, identity.name)),
			}),
		);
		if (signal.aborted) render.abort(signal.reason);
		else signal.addEventListener('abort', () => render.abort(signal.reason), { once: true });
		return render;
	};

	const renderPart = (render: PartRender, props: Record<string, unknown>, signal: AbortSignal): ReactNode =>
		renderer.createElement(() =>
			render(props, { children: renderer.createElement(SlotReference, { name: 'children' }), signal }),
		);

	/** @remarks It suspends, so it creates nothing: React calls it again from the start. */
	function PartView({ root, slots }: { root: PromiseLike<ReactNode>; slots: Record<string, ReactNode> }): ReactNode {
		const tree = use(root as Promise<ReactNode>);
		return createElement(
			PartRefreshContext,
			{ value: SERVER_REFRESH },
			createElement(PartSlotsContext, { value: slots }, tree),
		);
	}

	const createPart = (identity: DeclaredIdentity, render: PartRender): FunctionComponent<Record<string, unknown>> => {
		const component = Object.assign(() => null, {
			config: { identity: { id: identity.id, file: identity.file, integration: 'react-server' } },
		});
		const Nested = ({ children, ...props }: Record<string, unknown>) =>
			render(props, { children: children as ReactNode, signal: getPartSignal() });
		function FlightPart({ children, ...props }: Record<string, unknown>): ReactNode {
			const instance = useId();
			const signal = getPartSignal();
			const flight = start(renderPart(render, props, signal), { signal, identity });
			const text = new FlightText();
			const forHtml = new PassThrough();
			flight.pipe(leaveFlight(forHtml));
			forHtml.on('data', (chunk: Buffer) => text.write(chunk)).on('end', () => text.end());
			const root = createFromNodeStream<ReactNode>(forHtml, {});
			return createElement(
				Fragment,
				null,
				createElement(PartView, { root, slots: { children: children as ReactNode } }),
				createElement(FlightData, {
					text,
					root,
					instance,
					partKey: getForeignSubtreeKey(component, props),
					index: 0,
				}),
			);
		}
		return Object.assign(
			(props: Record<string, unknown>) => {
				const { children: _children, ...sent } = props;
				assertPartProps(identity, sent);
				return createElement(isInsideFlight() ? Nested : FlightPart, props);
			},
			{ displayName: identity.name },
		);
	};

	return {
		createPart,
		renderPart,
		/** @remarks No Page renders around it, so it opens the render context the lazy triggers of its Components need. */
		async respond(model, lifetime, identity) {
			const body = new PassThrough();
			const { value: flightRender } = await runWithComponentRenderContext(
				{
					currentIntegration: 'react',
					foreignChildRuntime: {
						interceptForeignChild: (input) => {
							refuseForeignComponent(input);
							return undefined;
						},
					},
					wrapContent: (content, wrapper) => wrapInFlight(content as ReactNode, wrapper),
				},
				async () =>
					start(model, {
						signal: lifetime.signal,
						identity,
						hasLeft: () => body.destroyed || lifetime.hasLeft(),
					}),
			);
			body.once('close', () => {
				if (!body.readableEnded) lifetime.leave();
				lifetime.end();
			});
			flightRender.pipe(body);
			return new Response(Readable.toWeb(body) as ReadableStream, {
				headers: { 'Content-Type': FLIGHT_CONTENT_TYPE, 'Cache-Control': 'no-store' },
			});
		},
	};
}

const SERVER_REFRESH = {
	pending: false,
	refresh: () => Promise.reject(new Error('A server part can only be refreshed in the browser.')),
};

type FlightDataProps = {
	text: FlightText;
	root: PromiseLike<ReactNode>;
	instance: string;
	partKey: string;
	index: number;
};

/**
 * One piece of a part's Flight output, then a Suspense boundary with the next.
 *
 * @remarks
 * The browser renders the same chain. React hydrates a boundary once the server has sent its content, so each piece is in
 * the document when the browser reads it: no inline script runs, and a strict Content Security Policy needs no exception.
 */
async function FlightData({ text, root, instance, partKey, index }: FlightDataProps): Promise<ReactNode> {
	if (index === 0) await Promise.resolve(root).catch(() => undefined);
	const piece = await text.next();
	return createElement(
		Fragment,
		null,
		createElement('script', {
			type: FLIGHT_DATA_TYPE,
			[FLIGHT_INSTANCE_ATTRIBUTE]: instance,
			[FLIGHT_KEY_ATTRIBUTE]: partKey,
			[FLIGHT_INDEX_ATTRIBUTE]: index,
			[FLIGHT_LAST_ATTRIBUTE]: piece.last ? '' : undefined,
			dangerouslySetInnerHTML: { __html: encodeFlightText(piece.text) },
		}),
		piece.last
			? null
			: createElement(
					Suspense,
					{ fallback: null },
					createElement(FlightData, { text, root, instance, partKey, index: index + 1 }),
				),
	);
}
