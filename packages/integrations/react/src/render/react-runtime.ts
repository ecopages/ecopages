/**
 * Resolves the React and React DOM modules used for SSR, and renders React trees to HTML with them.
 *
 * @remarks
 * Prefers the app's own React install so SSR identity matches the app bundle.
 * Falls back to the integration's React when the app package cannot resolve them.
 */

import { shouldLogPageFailure } from '@ecopages/core/integration';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createRequire } from 'node:module';
import { path } from '@ecopages/file-system/path';
import { text } from 'node:stream/consumers';
import { Logger } from '@ecopages/logger';
import type { ReactNode } from 'react';
import { ReactRenderError } from './errors.ts';
import type { ReactRuntime } from './layout-compose.ts';
import { onRenderAbort, runWithRenderSignal } from './render-signal.ts';
import { getThrownError } from './thrown-errors.ts';

const appLogger = new Logger('[ReactSSR]');

export type RenderReactHtmlOptions = {
	/** Milliseconds to wait for Suspense when no route render budget is active. */
	timeoutMs: number;
	/** Ends the waiting instead of the budget and `timeoutMs`. Its owner reports when it aborts. */
	signal?: AbortSignal;
	/** Ends the waiting too, and fails the render with its reason, when the client leaves. */
	clientSignal?: AbortSignal;
	/** Identity of the tree being rendered, used in timeout messages. */
	label: string;
	/** The CSP nonce for the form replay script. */
	nonce?: string;
	/**
	 * Starts every id `useId` makes, so several React trees can share a document. The browser has to hydrate with the
	 * same prefix.
	 */
	identifierPrefix?: string;
};

/**
 * One deadline shared by every React tree rendered for a route.
 *
 * @remarks
 * `warned` keeps the timeout warning to one per budget when several trees run past the deadline.
 */
type RenderBudget = {
	deadline: number;
	timeoutMs: number;
	label: string;
	warned: boolean;
};

const renderBudgetStorage = new AsyncLocalStorage<RenderBudget>();

/**
 * Runs `render` with one Suspense deadline shared by every {@link renderReactHtml} call inside it.
 *
 * @remarks
 * A route render makes several sequential React renders (the Page tree, queued children, each
 * component). Without a shared deadline each would wait the full limit, so a route could wait a
 * multiple of it.
 */
export function runWithRenderBudget<T>(
	options: Pick<RenderReactHtmlOptions, 'timeoutMs' | 'label'>,
	render: () => Promise<T>,
): Promise<T> {
	return renderBudgetStorage.run(
		{ deadline: Date.now() + options.timeoutMs, timeoutMs: options.timeoutMs, label: options.label, warned: false },
		render,
	);
}

export type ReactRuntimeModules = {
	react: ReactRuntime;
	reactDomStatic: typeof import('react-dom/static');
	reactDomServer: Pick<typeof import('react-dom/server'), 'renderToString'>;
	/** The Node build by its own name: under Bun, `react-dom/server` is a build without `renderToPipeableStream`. */
	reactDomServerNode: Pick<typeof import('react-dom/server.node'), 'renderToPipeableStream'>;
};

/**
 * Loads React and the server modules of React DOM as a module in `resolveFrom` imports them, so the renderer
 * shares the one React the app's modules import.
 *
 * @param resolveFrom - The folder of the server graph the app runs from, whose `node_modules` a standalone build
 * fills, or the app root for an app run from source; the working directory when `undefined`.
 */
export function resolveReactRuntimeModules(resolveFrom: string | undefined): ReactRuntimeModules {
	const appPackageJsonPath = path.resolve(resolveFrom || path.cwd(), 'package.json');

	try {
		const requireFromApp = createRequire(appPackageJsonPath);

		return {
			react: requireFromApp('react') as ReactRuntime,
			reactDomStatic: requireFromApp('react-dom/static'),
			reactDomServer: requireFromApp('react-dom/server'),
			reactDomServerNode: requireFromApp('react-dom/server.node'),
		};
	} catch {
		const requireFromIntegration = createRequire(import.meta.url);

		return {
			react: requireFromIntegration('react') as ReactRuntime,
			reactDomStatic: requireFromIntegration('react-dom/static'),
			reactDomServer: requireFromIntegration('react-dom/server'),
			reactDomServerNode: requireFromIntegration('react-dom/server.node'),
		};
	}
}

const DOCTYPE = '<!DOCTYPE html>';

/**
 * React's inline timing script, written after the root element (inside `<body>` for an `<html>`
 * root) when a boundary is still pending or moved out of line.
 *
 * @remarks
 * It only feeds React's client reveal timing for streamed boundaries, which a complete document
 * never uses. Left in, it makes the output two root nodes, so an Island Host loses its host
 * attributes and never hydrates, and it is an inline script a strict CSP blocks. React gives it an id on an `<html>`
 * root, which starts with the `identifierPrefix` of the render. The rest of the pattern is React's exact output, so
 * user markup is never matched.
 */
const REVEAL_TIMING_SCRIPT =
	/<script(?: id="_[^"]*R_")?>requestAnimationFrame\(function\(\)\{\$RT=performance\.now\(\)\}\);<\/script>/;

/**
 * Puts `nonce` on the script React adds to HTML with a form whose action is a function.
 *
 * @remarks
 * React writes it behind the tree, with the same text each time, so the text is read from a render of a lone form and
 * its last occurrence is React's. An author's script gets no nonce, even one that starts the same way.
 */
function addFormReplayNonce(runtime: ReactRuntimeModules, html: string, nonce: string): string {
	const form = runtime.reactDomServer.renderToString(runtime.react.createElement('form', { action: () => {} }));
	const [, action, replay] = /action="(javascript:[^"]*)"[\s\S]*?<script>([\s\S]*)<\/script>/.exec(form) ?? [];
	if (!action || !replay || !html.includes(`"${action}"`)) return html;
	const contentStart = html.lastIndexOf(`>${replay}</script>`);
	const tagStart = html.lastIndexOf('<script', contentStart);
	if (contentStart < 0 || !/^<script(?: id="[^"]*")?$/.test(html.slice(tagStart, contentStart))) return html;
	return `${html.slice(0, tagStart)}<script nonce="${nonce}"${html.slice(tagStart + '<script'.length)}`;
}

/**
 * Renders a React tree to complete HTML, waiting for every Suspense boundary to resolve.
 *
 * @remarks
 * - An error inside a Suspense boundary serves that boundary's fallback for the browser to retry, and is logged with
 *   `console.error` when the render ends. An AbortError is ignored only after this render's timeout has fired, so an
 *   aborted fetch still logs. Abort from the render timeout is the warning below, not a logged error.
 * - A redirect or a 404 thrown inside a boundary, also by a server component, answers nothing: a boundary is for what
 *   the Page can do without. It gives a warning in place of the error, as core does for a streamed Page.
 * - An error outside every boundary rejects the render as it was thrown, also by a server component, and its log is the
 *   caller's. What else was thrown is logged then only when it is a failure, and no redirect or 404.
 * - An error of a server component is not logged here, since its own render did.
 * - An unbounded `progressiveChunkSize` keeps resolved boundaries inline. With the default,
 *   React moves a large boundary after its fallback and reveals it with an inline script.
 *   React still moves a boundary with an eager image inside a `ViewTransition` and, in 19.2 only, one with a
 *   `precedence` stylesheet; that HTML fails the render.
 * - React prefixes an `<html>` root with a doctype; the document shell writes its own, so
 *   the prefix is dropped.
 * - Waiting is bounded by `signal` when it is given, else by the active {@link runWithRenderBudget}
 *   deadline, or by `timeoutMs` from now outside one. Past the deadline the tree still renders what needs no waiting. When the
 *   signal fires, unfinished boundaries stay in their fallback and the rest of the tree is served,
 *   the same outcome as a boundary that throws.
 * - When `clientSignal` aborts, nobody waits for the HTML, so the render fails with its reason and logs nothing,
 *   also when it waited for nothing.
 * - A component reads the signal that ends the waiting with `getRenderSignal`, so work it started stops with the
 *   render. In the second render below it has aborted already, so nothing starts again.
 * - `prerender` returns no HTML when the abort lands while the tree has no finished host element
 *   around its pending work: a shell still waiting outside every boundary, or a boundary at the
 *   root of the tree. The tree is then rendered once more with `renderToString`, which serves such
 *   a boundary's fallback, marked for the browser to render, and throws for a waiting shell. That
 *   throw fails the render. In development React writes into the marked boundary that
 *   `renderToString` does not support Suspense; the browser reports it as a recovered hydration
 *   error.
 * - The static renderer takes no nonce, so it is added to the one script a finished render keeps, which replays a
 *   form submitted before hydration.
 * - The Node stream variant is used because the web-stream `prerender` is only in the Node
 *   build from react-dom 19.2, while the peer range allows any React 19.
 */
export async function renderReactHtml(
	runtime: ReactRuntimeModules,
	element: ReactNode,
	options: RenderReactHtmlOptions,
): Promise<string> {
	const budget = renderBudgetStorage.getStore() ?? {
		deadline: Date.now() + options.timeoutMs,
		timeoutMs: options.timeoutMs,
		label: options.label,
		warned: false,
	};
	const { clientSignal } = options;
	const { signal, stop } = options.signal
		? { signal: options.signal, stop: () => {} }
		: startWaiting(budget.deadline, clientSignal);
	let stopListening = () => {};
	const failures: unknown[] = [];

	try {
		const { prelude } = await runWithRenderSignal(signal, () => {
			const rendering = new AbortController();
			stopListening = onRenderAbort(signal, () => rendering.abort(signal.reason));
			return runtime.reactDomStatic.prerenderToNodeStream(element, {
				identifierPrefix: options.identifierPrefix,
				progressiveChunkSize: Number.POSITIVE_INFINITY,
				signal: rendering.signal,
				onError(error) {
					if (signal.aborted && (error === signal.reason || isAbortError(error))) {
						return;
					}
					const thrown = getThrownError(signal, error);
					if (thrown === error || !shouldLogPageFailure(thrown)) failures.push(thrown);
				},
			});
		});
		clientSignal?.throwIfAborted();
		const timedOut = signal.aborted;
		stop();

		const prerendered = await text(prelude);
		const html =
			timedOut && prerendered === ''
				? runWithRenderSignal(signal, () =>
						renderFallbackHtml(
							runtime,
							element,
							options.label,
							options.signal
								? 'time limit of the streamed Page'
								: `${budget.timeoutMs}ms render time limit`,
							options.identifierPrefix,
						),
					)
				: prerendered;
		if (timedOut && !options.signal && !budget.warned) {
			budget.warned = true;
			appLogger.warn(
				`React server rendering of ${budget.label} stopped after ${budget.timeoutMs}ms: a Suspense boundary did not settle in time.`,
			);
		}
		const markup = html.startsWith(DOCTYPE) ? html.slice(DOCTYPE.length) : html;
		assertNoOutlinedSuspenseBoundary(markup, options.label);
		const complete = markup.replace(REVEAL_TIMING_SCRIPT, '');
		logErrors(failures.filter(shouldLogPageFailure));
		if (!failures.every(shouldLogPageFailure)) warnUnansweredThrow(budget.label);
		return options.nonce ? addFormReplayNonce(runtime, complete, options.nonce) : complete;
	} catch (error) {
		const thrown = getThrownError(signal, error);
		logErrors(failures.filter((failure) => failure !== thrown && shouldLogPageFailure(failure)));
		throw thrown;
	} finally {
		stop();
		stopListening();
	}
}

/** Names no redirect target, whose query can hold a token. */
function warnUnansweredThrow(label: string): void {
	appLogger.warn(
		`A component of ${label} threw a redirect or an HttpError inside a <Suspense> boundary, which does not answer the request: the boundary shows its fallback and the status stays 200. Throw it outside the boundary.`,
	);
}

const logErrors = (errors: readonly unknown[]): void => {
	for (const error of errors) console.error(error);
};

/** A signal that aborts at `deadline`, or with the reason of `clientSignal`, until `stop` is called. */
function startWaiting(deadline: number, clientSignal?: AbortSignal): { signal: AbortSignal; stop: () => void } {
	const controller = new AbortController();
	const leave = () => controller.abort(clientSignal?.reason);
	const timer = setTimeout(() => controller.abort(), Math.max(0, deadline - Date.now()));
	if (clientSignal?.aborted) leave();
	else clientSignal?.addEventListener('abort', leave, { once: true });
	return {
		signal: controller.signal,
		stop() {
			clearTimeout(timer);
			clientSignal?.removeEventListener('abort', leave);
		},
	};
}

function renderFallbackHtml(
	runtime: ReactRuntimeModules,
	element: ReactNode,
	label: string,
	limit: string,
	identifierPrefix: string | undefined,
): string {
	try {
		return runtime.reactDomServer.renderToString(element, { identifierPrefix });
	} catch (error) {
		throw new ReactRenderError(
			`React server rendering of ${label} produced no HTML: its shell did not finish within the ${limit}.`,
			{ cause: error },
		);
	}
}

/**
 * React's call that swaps an outlined boundary's hidden segment in, closing its inline script.
 *
 * @remarks
 * React writes boundary and segment ids as hex counters, behind the `identifierPrefix` of the render. The hidden segment's wrapper depends on
 * where the boundary sits (`<div hidden>`, `<table hidden>`, `<svg>`), so the reveal call is the
 * one marker every outlined boundary shares.
 */
const OUTLINED_BOUNDARY_REVEAL = /\$RC\("[^"]*B:[0-9a-f]+","[^"]*S:[0-9a-f]+"\)<\/script>/;

/**
 * @remarks
 * Even with an unbounded `progressiveChunkSize`, React outlines a boundary that holds an eager image inside a
 * `ViewTransition`, and in 19.2 one that renders a `precedence` stylesheet. `<template id="B:` also marks
 * pending, errored and aborted boundaries that must keep serving their fallback,
 * so this looks for the reveal of a completed segment. Matching React's exact
 * call keeps user markup that mentions `id="S:` or `$RC(` from failing the render.
 */
function assertNoOutlinedSuspenseBoundary(html: string, label: string): void {
	if (OUTLINED_BOUNDARY_REVEAL.test(html)) {
		throw new ReactRenderError(
			`React server rendering of ${label} moved a Suspense boundary out of line. If the boundary renders an image inside a ViewTransition, give the image loading="lazy". If it renders a link with rel="stylesheet" and a precedence, declare the stylesheet as a Dependency instead, or update React from 19.2 to 19.3.`,
		);
	}
}

function isAbortError(error: unknown): boolean {
	return error instanceof Error && error.name === 'AbortError';
}
