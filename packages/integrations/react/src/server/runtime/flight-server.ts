/// <reference path="../react-server-dom-parcel.d.ts" />

/**
 * Renders server components for Pages, and what a server function or a refresh sends.
 *
 * @remarks
 * React's Flight renderer runs the components with the `react-server` build of React, and the React of the Page makes
 * HTML of what it writes. Only an app that declares a server component, or a function that answers with elements, loads this.
 *
 * @module
 */

import { isUtf8 } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { PassThrough, Readable } from 'node:stream';
import { runWithComponentRenderContext, shouldLogPageFailure } from '@ecopages/core/integration';
import { Logger } from '@ecopages/logger';
import {
	createElement,
	Fragment,
	Suspense,
	use,
	useId,
	type ComponentType,
	type FunctionComponent,
	type ReactNode,
} from 'react';
import { createFromNodeStream } from 'react-server-dom-parcel/client.node';
import {
	FOREIGN_SUBTREE_DISPLAY,
	FOREIGN_SUBTREE_KEY_ATTRIBUTE,
	FOREIGN_SUBTREE_TAG,
} from '../../hydration/foreign-subtree.ts';
import { runWithRenderSignal } from '../../render/render-signal.ts';
import { keepThrownError } from '../../render/thrown-errors.ts';
import type { DeclaredIdentity } from '../types.ts';
import type { CallLifetime } from './endpoint.ts';
import { installModuleRequire, registerClientModule } from './client-reference.ts';
import {
	encodeFlightText,
	FLIGHT_BASE64_ATTRIBUTE,
	FLIGHT_CONTENT_TYPE,
	FLIGHT_DATA_TYPE,
	FLIGHT_INDEX_ATTRIBUTE,
	FLIGHT_INSTANCE_ATTRIBUTE,
	FLIGHT_KEY_ATTRIBUTE,
	FLIGHT_LAST_ATTRIBUTE,
} from './flight-data.ts';
import { explainServerError } from './explain-server-error.ts';
import { leaveFlight, runInsideFlight } from './inside-flight.ts';
import { LazyTriggerHtml, wrapInFlight } from './lazy-trigger.ts';
import { refuseForeignComponent } from './foreign-component.ts';
import { getServerPartKey } from './part-key.ts';
import { assertPartProps } from './part-props.ts';
import { getPartSignal } from './part-signal.ts';
import {
	LAZY_TRIGGER_MODULE_ID,
	PartRefreshContext,
	PartSlotsContext,
	Slot,
	SLOT_MODULE_ID,
	SlotReference,
} from './part-context.ts';
import { setFlightRuntime } from './server-function.ts';

export { registerClientModule, registerIslands } from './client-reference.ts';

installModuleRequire();
registerClientModule(SLOT_MODULE_ID, { Slot });
registerClientModule(LAZY_TRIGGER_MODULE_ID, { LazyTrigger: LazyTriggerHtml });

const appLogger = new Logger('[ReactServer]');

type FlightRender = { pipe<T extends NodeJS.WritableStream>(destination: T): T; abort(reason?: unknown): void };

/** What `flight-renderer.ts` exports in the build of server components. */
export type FlightRenderer = {
	renderToPipeableStream(
		model: unknown,
		options?: { onError?: (error: unknown) => string | undefined },
	): FlightRender;
	/**
	 * The one of the renderer's own React.
	 *
	 * @remarks
	 * An element the React of the Page makes during a render names a component of that render as its owner, which the
	 * development build of the renderer cannot describe.
	 */
	createElement: typeof createElement;
};

/** What the stand-in of a module does with the parts and functions it declares. */
export type FlightRuntime = {
	/**
	 * The component a Page renders for `part`.
	 *
	 * @param sendsFlight - Whether the browser gets the Flight output beside the HTML, to run the client components in it.
	 */
	createPart(
		identity: DeclaredIdentity,
		part: ComponentType<Record<string, unknown>>,
		sendsFlight: boolean,
	): FunctionComponent<Record<string, unknown>>;
	/** Lets `declared`, a server function, send elements to its caller, and returns it. */
	answer<T extends object>(declared: T): T;
	/** Streams `model` to the caller, and ends the call's lifetime with the response, or aborts it when nobody reads on. */
	respond(model: unknown, lifetime: CallLifetime, identity: DeclaredIdentity): Promise<Response>;
};

const describePart = ({ name, file }: DeclaredIdentity): string => `${name} (${file})`;

/** The bytes of a Flight stream, in batches of what arrived together. */
class FlightBytes {
	private chunks: Buffer[] = [];
	private ended = false;
	private wake: (() => void) | undefined;

	constructor(stream: Readable) {
		stream.on('data', (chunk: Buffer) => {
			this.chunks.push(chunk);
			this.wake?.();
		});
		stream.on('end', () => {
			this.ended = true;
			this.wake?.();
		});
	}

	/** Waits for bytes or the end, then for the rest of the same turn, so a part with no slow content is one batch. */
	async next(): Promise<{ bytes: Buffer; last: boolean }> {
		while (this.chunks.length === 0 && !this.ended) {
			await new Promise<void>((resolve) => (this.wake = resolve));
		}
		this.wake = undefined;
		await new Promise((resolve) => setImmediate(resolve));
		const bytes = Buffer.concat(this.chunks);
		this.chunks = [];
		return { bytes, last: this.ended };
	}
}

/**
 * Logs what a part threw and gives the browser its digest.
 *
 * @remarks
 * React's production build sends the digest and not the message. A redirect or a 404 is logged too, as information: the
 * browser can meet its digest later, in an element a client component did not show at first. The target of a redirect
 * stays out, since its query can hold a token.
 */
function reportError(error: unknown, part: string | undefined): string {
	const digest = randomUUID().slice(0, 8);
	explainServerError(error, part);
	if (!shouldLogPageFailure(error))
		appLogger.info(
			`A server part answered (digest ${digest}): ${error instanceof Response ? error.status : String(error)}`,
		);
	else appLogger.error(`A server part failed (digest ${digest})`, error as Error);
	return digest;
}

export function createFlightRuntime(renderer: FlightRenderer): FlightRuntime {
	const start = (
		model: unknown,
		{
			signal,
			identity,
			hasLeft = () => signal.aborted,
			onError = (error) => reportError(error, identity.name),
		}: {
			signal: AbortSignal;
			identity: DeclaredIdentity;
			hasLeft?: () => boolean;
			/** Returns the digest the browser gets. */
			onError?: (error: unknown) => string;
		},
	): FlightRender => {
		const render = runWithRenderSignal(signal, () =>
			runInsideFlight(describePart(identity), () =>
				renderer.renderToPipeableStream(model, {
					onError: (error) => (hasLeft() ? undefined : onError(error)),
				}),
			),
		);
		if (signal.aborted) render.abort(signal.reason);
		else signal.addEventListener('abort', () => render.abort(signal.reason), { once: true });
		return render;
	};

	/** @remarks It suspends, so it creates nothing: React calls it again from the start. */
	function PartView({ root, slots }: { root: PromiseLike<ReactNode>; slots: Record<string, ReactNode> }): ReactNode {
		const tree = use(root);
		return createElement(
			PartRefreshContext,
			{ value: SERVER_REFRESH },
			createElement(PartSlotsContext, { value: slots }, tree),
		);
	}

	/** Renders `part` once for the HTML of a Page. */
	const renderPart = (
		identity: DeclaredIdentity,
		part: ComponentType<Record<string, unknown>>,
		props: Record<string, unknown>,
	) => {
		const slot = identity.takesChildren
			? { children: renderer.createElement(SlotReference, { name: 'children' }) }
			: undefined;
		const output = new PassThrough();
		const signal = getPartSignal();
		start(renderer.createElement(part, { ...props, ...slot }), {
			signal,
			identity,
			onError(error) {
				const digest = reportError(error, identity.name);
				keepThrownError(signal, digest, error);
				return digest;
			},
		}).pipe(leaveFlight(output));
		return output;
	};

	const readRoot = (output: Readable) => createFromNodeStream<ReactNode>(output, {});

	const createHtmlPart =
		(identity: DeclaredIdentity, part: ComponentType<Record<string, unknown>>) =>
		(props: Record<string, unknown>): ReactNode =>
			createElement(
				FOREIGN_SUBTREE_TAG,
				{
					[FOREIGN_SUBTREE_KEY_ATTRIBUTE]: getServerPartKey(identity.id, props),
					style: { display: FOREIGN_SUBTREE_DISPLAY },
				},
				createElement(PartView, { root: readRoot(renderPart(identity, part, props)), slots: {} }),
			);

	const createFlightPart = (identity: DeclaredIdentity, part: ComponentType<Record<string, unknown>>) =>
		function FlightPart({ children, ...props }: Record<string, unknown>): ReactNode {
			const instance = useId();
			const output = renderPart(identity, part, props);
			const bytes = new FlightBytes(output);
			const root = readRoot(output);
			return createElement(
				Fragment,
				null,
				createElement(PartView, { root, slots: { children: children as ReactNode } }),
				createElement(FlightData, {
					bytes,
					root,
					instance,
					partKey: getServerPartKey(identity.id, props),
					index: 0,
				}),
			);
		};

	const runtime: FlightRuntime = {
		createPart(identity, part, sendsFlight) {
			const View = sendsFlight ? createFlightPart(identity, part) : createHtmlPart(identity, part);
			const PagePart = (props: Record<string, unknown>) => {
				assertPartProps(identity, props);
				return createElement(View, props);
			};
			setFlightRuntime(part, runtime, PagePart);
			return Object.assign(PagePart, { displayName: identity.name });
		},
		answer(declared) {
			setFlightRuntime(declared, runtime);
			return declared;
		},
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
	return runtime;
}

const SERVER_REFRESH = {
	pending: false,
	refresh: () => Promise.reject(new Error('A server part can only be refreshed in the browser.')),
};

type FlightDataProps = {
	bytes: FlightBytes;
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
async function FlightData({ bytes, root, instance, partKey, index }: FlightDataProps): Promise<ReactNode> {
	if (index === 0) await Promise.resolve(root).catch(() => undefined);
	const piece = await bytes.next();
	const isText = isUtf8(piece.bytes);
	return createElement(
		Fragment,
		null,
		createElement('script', {
			type: FLIGHT_DATA_TYPE,
			[FLIGHT_INSTANCE_ATTRIBUTE]: instance,
			[FLIGHT_KEY_ATTRIBUTE]: partKey,
			[FLIGHT_INDEX_ATTRIBUTE]: index,
			[FLIGHT_LAST_ATTRIBUTE]: piece.last ? '' : undefined,
			[FLIGHT_BASE64_ATTRIBUTE]: isText ? undefined : '',
			dangerouslySetInnerHTML: { __html: encodeFlightText(piece.bytes.toString(isText ? 'utf8' : 'base64')) },
		}),
		piece.last
			? null
			: createElement(
					Suspense,
					{ fallback: null },
					createElement(FlightData, { bytes, root, instance, partKey, index: index + 1 }),
				),
	);
}
