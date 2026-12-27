/// <reference path="../react-server-dom-parcel.d.ts" />

/**
 * The browser half of a Flight part, and the reader of React elements a server function returned.
 *
 * @module
 */

import { getMountGeneration, getPageState } from '../../hydration/browser/page-runtime-api.ts';
import {
	Component,
	createElement,
	Fragment,
	Suspense,
	use,
	useCallback,
	useEffect,
	useId,
	useMemo,
	useState,
	useSyncExternalStore,
	useTransition,
	type ComponentType,
	type ReactNode,
} from 'react';
import { createFromReadableStream } from 'react-server-dom-parcel/client.browser';
import { installModuleRequire, registerClientModule } from './client-reference.ts';
import { postToServer } from './call-server.ts';
import {
	decodeFlightText,
	FLIGHT_BASE64_ATTRIBUTE,
	FLIGHT_CONTENT_TYPE,
	FLIGHT_DATA_TYPE,
	FLIGHT_INDEX_ATTRIBUTE,
	FLIGHT_INSTANCE_ATTRIBUTE,
	FLIGHT_KEY_ATTRIBUTE,
	FLIGHT_LAST_ATTRIBUTE,
} from './flight-data.ts';
import { LazyTrigger } from './lazy-trigger-browser.ts';
import { LAZY_TRIGGER_MODULE_ID, PartRefreshContext, PartSlotsContext, Slot, SLOT_MODULE_ID } from './part-context.ts';
import { describeForeignAnswer, readFailure } from './read-failure.ts';
import { nextRequest, showRefreshed, type ShownOutput } from './shown-output.ts';
import { getServerPartKey } from './part-key.ts';

export { registerClientModule, registerIslands } from './client-reference.ts';

installModuleRequire();
registerClientModule(SLOT_MODULE_ID, { Slot });
registerClientModule(LAZY_TRIGGER_MODULE_ID, { LazyTrigger });

type Tree = PromiseLike<ReactNode>;

/** The Flight output of one part, read from the document piece by piece. */
class DocumentFlight {
	readonly root: Tree;
	private controller!: ReadableStreamDefaultController<Uint8Array>;
	private readonly read = new Map<number, { last: boolean }>();
	private readonly find: (index: number) => Element | null;

	constructor(find: (index: number) => Element | null) {
		this.find = find;
		const stream = new ReadableStream<Uint8Array>({ start: (controller) => void (this.controller = controller) });
		this.root = createFromReadableStream<ReactNode>(stream);
		this.take(0);
	}

	/**
	 * Hands piece `index` to React once, however often React renders the component that asks for it.
	 *
	 * @remarks
	 * A piece can be missing for good: the server leaves out what a `Suspense` still waited for at its time limit, and a
	 * response can be cut off. The stream then stays open, so a `Suspense` that waits keeps its fallback and the rest of
	 * the page works.
	 * Closed, what waits for the piece would fail, and without an error boundary take the React root of the page.
	 */
	take(index: number): { last: boolean } {
		const known = this.read.get(index);
		if (known) return known;
		const element = this.find(index);
		const piece = { last: element?.hasAttribute(FLIGHT_LAST_ATTRIBUTE) ?? true };
		this.read.set(index, piece);
		if (!element) {
			console.error(
				"[ecopages] Part of a server component's output did not arrive with the page, so what waits for it stays as it is. The server render passed its time limit, or the page was cut off.",
			);
			return piece;
		}
		const text = decodeFlightText(element.textContent ?? '');
		this.controller.enqueue(
			element.hasAttribute(FLIGHT_BASE64_ATTRIBUTE)
				? Uint8Array.from(atob(text), (byte) => byte.charCodeAt(0))
				: new TextEncoder().encode(text),
		);
		if (piece.last) this.controller.close();
		return piece;
	}

	/** Reads every piece there is, up to the last one or the first that is missing. */
	takeAll(): this {
		for (let index = 0; !this.take(index).last;) index += 1;
		return this;
	}

	/**
	 * Reads every piece once the document of the page is parsed, not only those React hydrates.
	 *
	 * @remarks
	 * React hydrates the element of a piece only after what is before it in the part. A component that answered after
	 * the `render` of its part returned is in a later piece, and hydrating the part waits for it, so without this each
	 * would wait for the other.
	 */
	readOnceParsed(): this {
		if (document.readyState !== 'loading') this.takeAll();
		else document.addEventListener('DOMContentLoaded', () => this.takeAll(), { once: true });
		return this;
	}
}

const selector = (attribute: string, value: string, index: number): string =>
	`script[type="${FLIGHT_DATA_TYPE}"][${attribute}="${CSS.escape(value)}"][${FLIGHT_INDEX_ATTRIBUTE}="${index}"]`;

/** What a part shows first: its place in the document it hydrates, or its output in the page a navigation fetched. */
type FirstOutput = { root: Tree; hydrates?: DocumentFlight; from: Document | undefined };

/**
 * The outputs React has not committed yet: of a hydrating part by the element of its first piece, and of any other by
 * its key.
 *
 * @remarks
 * React throws away what a render that suspends has set and renders it again, so an output is kept here until the part
 * that shows it is committed. Without it each attempt would read or request the output again, and never end. `useId`
 * cannot name an output: a part that does not hydrate gets a new one at each attempt, and the parts of two Pages can
 * get the same one. An element belongs to one document. A key does not, so an output kept by one also records its React
 * Page, by server document and root, and the next lookup from another Page drops it. Islands without a React Page record
 * none, so an output they did not commit stays until a part with its key is committed.
 */
const hydrating = new WeakMap<Element, DocumentFlight>();

type Shown = { root: Tree; from: Document | undefined; mount: number };
const showing = new Map<string, Shown>();

function keepUntilCommitted(key: string, from: Document | undefined, read: () => Tree): Tree {
	const mount = getMountGeneration();
	const known = showing.get(key);
	if (known && known.from === from && known.mount === mount) return known.root;
	for (const [other, output] of showing) {
		if (output.from !== from || output.mount !== mount) showing.delete(other);
	}
	const output = { root: read(), from, mount };
	showing.set(key, output);
	return output.root;
}

function readFromDocument(partKey: string, source: Document): Tree | undefined {
	const instance = source
		.querySelector(selector(FLIGHT_KEY_ATTRIBUTE, partKey, 0))
		?.getAttribute(FLIGHT_INSTANCE_ATTRIBUTE);
	if (instance === null || instance === undefined) return undefined;
	return new DocumentFlight((index) =>
		source.querySelector(selector(FLIGHT_INSTANCE_ATTRIBUTE, instance, index)),
	).takeAll().root;
}

/** The output a part shows for its props: from the document of the page, or else what `otherwise` gives. */
function findOutput(partKey: string, from: Document | undefined, otherwise: () => Tree): Tree {
	return keepUntilCommitted(partKey, from, () => readFromDocument(partKey, from ?? document) ?? otherwise());
}

function findFirstOutput(instance: string, partKey: string, fetchPart: () => Tree): FirstOutput {
	const from = getPageState()?.document;
	const live = (index: number) => document.querySelector(selector(FLIGHT_INSTANCE_ATTRIBUTE, instance, index));
	const first = live(0);
	if (!first) return { root: findOutput(partKey, from, fetchPart), from };
	let flight = hydrating.get(first);
	if (!flight) hydrating.set(first, (flight = new DocumentFlight(live).readOnceParsed()));
	return { root: flight.root, hydrates: flight, from };
}

function decodeResponse(response: Response): Tree {
	return createFromReadableStream<ReactNode>(response.body!);
}

/** Reads the React output of a server function, or `undefined` when it returned data. */
export function readFlightResponse(response: Response): PromiseLike<unknown> | undefined {
	return response.headers.get('content-type')?.startsWith(FLIGHT_CONTENT_TYPE) ? decodeResponse(response) : undefined;
}

/** The errors of requests for a part, so {@link RequestFailure} tells them from an error in what a part shows. */
const failedRequests = new WeakSet<object>();

/**
 * Commits the part once with nothing in it when a request for its output fails, and then gives the error to the page.
 *
 * @remarks
 * An output waits in {@link showing} until its part is committed, and a part whose render throws never is. So without
 * this the failed output would stay there, and an error boundary of the page that tries again would get the same error
 * back without a request.
 */
class RequestFailure extends Component<
	{ children?: ReactNode },
	{ failure?: { error: unknown }; committed?: boolean }
> {
	override state: { failure?: { error: unknown }; committed?: boolean } = {};

	static getDerivedStateFromError(error: unknown) {
		return { failure: { error } };
	}

	override componentDidCatch(): void {
		this.setState({ committed: true });
	}

	override render(): ReactNode {
		const { failure, committed } = this.state;
		if (!failure) return this.props.children;
		if (committed || !failedRequests.has(failure.error as object)) throw failure.error;
		return null;
	}
}

function PartView({ root }: { root: Tree }): ReactNode {
	return use(root);
}

/** The browser half of a part: it hydrates the server's output, and `refresh` puts newer output in its place. */
export function flightPartReference(
	id: string,
	name: string,
	refreshable: boolean,
): ComponentType<Record<string, unknown>> {
	function fetchTree(props: Record<string, unknown>): Tree {
		return requestTree(props).catch((error: unknown) => {
			if (typeof error === 'object' && error !== null) failedRequests.add(error);
			throw error;
		});
	}

	async function requestTree(props: Record<string, unknown>): Promise<ReactNode> {
		if (!refreshable) {
			console.error(
				`[ecopages] The server component ${name} got new props in the browser, so it renders empty: the server rendered it with other props, and it has no "refresh" to ask the server for more.`,
			);
			return null;
		}
		const response = await postToServer(id, props);
		if (!response.ok) throw await readFailure(name, response);
		const output = readFlightResponse(response);
		if (!output) throw describeForeignAnswer(name, response);
		return (await output) as ReactNode;
	}

	function FlightPart({ children, ...props }: Record<string, unknown>): ReactNode {
		const instance = useId();
		const partKey = getServerPartKey(id, props);
		const [first] = useState(() => findFirstOutput(instance, partKey, () => fetchTree(props)));
		const [shown, setShown] = useState<ShownOutput>(() => ({
			root: first.root,
			partKey,
			from: first.from,
			request: nextRequest(),
		}));
		const [pending, startTransition] = useTransition();
		const from = getPageState()?.document;

		if (shown.partKey !== partKey || shown.from !== from) {
			const root = findOutput(partKey, from, () => (shown.partKey === partKey ? shown.root : fetchTree(props)));
			setShown({ root, partKey, from, request: nextRequest() });
		}

		useEffect(() => {
			for (const [key, output] of showing) if (output.root === shown.root) showing.delete(key);
		}, [shown.root]);

		const propsText = JSON.stringify(props);
		const refresh = useCallback(
			() =>
				new Promise<void>((resolve, reject) => {
					startTransition(async () => {
						const request = nextRequest();
						try {
							const root = fetchTree(JSON.parse(propsText));
							await root;
							startTransition(() =>
								setShown((current) => showRefreshed(current, { root, partKey, from, request })),
							);
							resolve();
						} catch (error) {
							reject(error);
						}
					});
				}),
			[propsText, partKey, from],
		);
		const refreshApi = useMemo(() => (refreshable ? { refresh, pending } : undefined), [refresh, pending]);
		const slots = useMemo(() => ({ children: children as ReactNode }), [children]);

		return createElement(
			Fragment,
			null,
			createElement(
				PartRefreshContext,
				{ value: refreshApi },
				createElement(
					PartSlotsContext,
					{ value: slots },
					createElement(RequestFailure, null, createElement(PartView, { root: shown.root })),
				),
			),
			first.hydrates ? createElement(FlightData, { flight: first.hydrates, index: 0 }) : null,
		);
	}
	return Object.assign(FlightPart, { displayName: name });
}

const never = () => () => undefined;

/**
 * Mirrors the server's chain of data elements, so React finds the tree it hydrates.
 *
 * @remarks
 * Each piece is read when React hydrates its boundary, and its element leaves the document right after, so the text is
 * not kept twice. The next boundary is one element for good: a new one would make React drop content still on its way.
 */
function FlightData({ flight, index }: { flight: DocumentFlight; index: number }): ReactNode {
	const hydrating = useSyncExternalStore(
		never,
		() => false,
		() => true,
	);
	const [{ last }] = useState(() => flight.take(index));
	const [next] = useState(() =>
		last
			? null
			: createElement(Suspense, { fallback: null }, createElement(FlightData, { flight, index: index + 1 })),
	);
	return createElement(
		Fragment,
		null,
		hydrating
			? createElement('script', {
					type: FLIGHT_DATA_TYPE,
					suppressHydrationWarning: true,
					dangerouslySetInnerHTML: { __html: '' },
				})
			: null,
		next,
	);
}
