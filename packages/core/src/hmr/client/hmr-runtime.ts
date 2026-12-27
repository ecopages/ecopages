/**
 * Ecopages HMR Runtime
 * Injected into the browser to handle Hot Module Replacement updates.
 *
 * @remarks
 * It is the first module script of a development page, so it records the server head (`recordServerHead`) before
 * any script of the page runs: a head update after an edit then keeps the head elements the page inserts at
 * runtime.
 */

import { getEcoNavigationRuntime } from '../../router/client/navigation-coordinator.ts';
import { recordServerHead } from '../../router/client/navigation-head.ts';
import { applyModuleUpdate } from './module-update.ts';
import {
	DEV_BUILD_VERSION_URL,
	DEV_CHANGE_PARAM,
	DEV_CONFIRM_EVENT,
	DEV_RECOVER_EVENT,
	DEV_RELOAD_EVENT,
} from '../dev-recovery-events.ts';
import { getHmrHandlers, recordUnhandledUpdate, recordUpdate } from './hmr-handler-registry.ts';
import { setHmrConnected } from './hmr-session.ts';
import { getActivePageModule } from '../../client/active-page-module.ts';
import { recordHmrUpdateBatch } from './hmr-update-batch.ts';
import { findCurrentUrl } from './refused-import.ts';
import { resetBuildErrors, reportBuildError } from './build-error-presentation.ts';
import { readBrowserBuild, BROWSER_BUILD_PARAM } from '../../router/client/browser-build.ts';
import {
	DEV_CHANGE_META,
	DEV_FAILED_DOCUMENT_META,
	ECO_HMR_HREF_ATTRIBUTE,
	ECO_HMR_INLINE_ATTRIBUTE,
} from '../../client/navigation-attributes.ts';

interface HMRPayload {
	type: 'reload' | 'error' | 'errors-changed' | 'update' | 'css-update' | 'layout-update';
	path?: string;
	message?: string;
	timestamp?: number;
	moduleUrl?: string;
	reason?: 'outdated-build' | 'missed-change';
	fallback?: HMRPayload[];
	documentChanged?: boolean;
	batch?: number;
	change?: number;
}

const RECONNECT_MIN_DELAY_MS = 100;
const RECONNECT_MAX_DELAY_MS = 5_000;
/** How long a connection must last to count as the server being back. */
const STABLE_CONNECTION_MS = 1_000;

(function () {
	let socket: WebSocket;
	/** When the server was last lost, or `undefined` while it is known to be back. */
	let disconnectedAt: number | undefined;
	/** When the current connection opened, or `undefined` while there is none. */
	let connectedAt: number | undefined;
	let hasConnected = false;
	/** Whether the server asked this document to recover, so its version does not end the count of the reloads. */
	let recovers = false;
	/**
	 * The newest change of the source this page holds: the one its document names, then that of each event received.
	 *
	 * @remarks
	 * The document is read once, before a router can swap its head. A soft navigation brings the `<meta>` of another
	 * document while Layouts and islands of the first one can stay.
	 */
	let latestChange = document.querySelector(`meta[name="${DEV_CHANGE_META}"]`)?.getAttribute('content') ?? null;

	/**
	 * @remarks
	 * The URL carries the vendor graph version the page was rendered at, so the server tells a page rendered against
	 * an earlier vendor build to reload even when the rebuild committed before the socket opened. It also carries the
	 * newest change the page holds, so the server does the same for a save the page could not hear of.
	 */
	function socketUrl(): string {
		const url = new URL(`ws://${location.host}/_hmr`);
		const version = readBrowserBuild(document);
		if (version !== null) url.searchParams.set(BROWSER_BUILD_PARAM, version);
		if (latestChange !== null) url.searchParams.set(DEV_CHANGE_PARAM, latestChange);
		return url.href;
	}

	/**
	 * Tells the recovery script that the server names the version the document holds, which ends its count of reloads.
	 *
	 * @remarks
	 * A connected socket only means the runtimes loaded: the graph can commit between the load and the connection, and
	 * the document is then outdated and the next reload counts as one more of the same recovery. The recovery script
	 * owns the count and keeps it while a reload it scheduled is pending, so a confirmation that was in flight when a
	 * newer message asked for a reload does not forget it.
	 */
	async function confirmBuild() {
		const held = readBrowserBuild(document);
		if (held === null) return;
		try {
			const response = await fetch(DEV_BUILD_VERSION_URL, { cache: 'no-store' });
			if (response.ok && (await response.text()).trim() === held && !recovers) {
				window.dispatchEvent(new Event(DEV_CONFIRM_EVENT));
			}
		} catch {
			return;
		}
	}

	/**
	 * @remarks
	 * The server greets each connection with the errors that stand. A tab that reconnects may have missed the end of
	 * one it shows, so it forgets them all first.
	 */
	function connect() {
		socket = new WebSocket(socketUrl());

		socket.addEventListener('open', () => {
			console.log('[ecopages] HMR Connected');
			if (hasConnected) resetBuildErrors();
			hasConnected = true;
			setHmrConnected(true);
			void confirmBuild();
			connectedAt = performance.now();
		});

		socket.addEventListener('message', async (event) => {
			disconnectedAt = undefined;
			try {
				const payload: HMRPayload = JSON.parse(event.data);
				await handleMessage(payload);
			} catch (e) {
				console.error('[ecopages] Invalid HMR message:', e);
			}
		});

		socket.addEventListener('close', () => {
			setHmrConnected(false);
			setTimeout(connect, reconnectDelay());
		});
	}

	/**
	 * How long to wait before the next connection: a quarter of the time the server has been away, within
	 * {@link RECONNECT_MIN_DELAY_MS} and {@link RECONNECT_MAX_DELAY_MS}.
	 *
	 * @remarks
	 * The page shows an edit that restarted the server only once it connects again, so it waits at most a quarter
	 * longer than the restart took. It never gives up: a tab left open recovers whenever the server comes back.
	 * A connection that is accepted and dropped at once, as a proxy in front of a stopped server does, is not the
	 * server being back: only a message, or {@link STABLE_CONNECTION_MS} of being open, ends the time away.
	 */
	function reconnectDelay(): number {
		const now = performance.now();
		if (connectedAt !== undefined && now - connectedAt >= STABLE_CONNECTION_MS) disconnectedAt = undefined;
		connectedAt = undefined;
		disconnectedAt ??= now;
		return Math.min(RECONNECT_MAX_DELAY_MS, Math.max(RECONNECT_MIN_DELAY_MS, (now - disconnectedAt) / 4));
	}

	/**
	 * @remarks
	 * The server owns which build errors stand, and sends them all after every other event. The page therefore forgets
	 * the ones it shows on every event but an `error`. An `errors-changed` does nothing else: the server sends it when
	 * an error ended and no other event says so.
	 * This is done once for a message, and not for the fallback events of an update, which run after its handlers
	 * declined and so after errors the server sent since.
	 */
	async function handleMessage(payload: HMRPayload) {
		if (payload.type !== 'error') {
			resetBuildErrors();
		}
		if (payload.reason !== undefined) recovers = true;
		if (payload.change !== undefined) {
			latestChange = String(payload.change);
		}
		if (payload.batch !== undefined) {
			recordHmrUpdateBatch(payload.batch);
		}
		await applyEvent(payload);
	}

	/**
	 * @remarks
	 * Every `reload` goes through the recovery script, which navigates only once the dev server answers, so a reload
	 * asked for just before a restart does not land on the browser's connection error page.
	 */
	async function applyEvent(payload: HMRPayload) {
		const navigationRuntime = getEcoNavigationRuntime();

		switch (payload.type) {
			case 'reload':
				await waitForNavigationToSettle(navigationRuntime);
				window.dispatchEvent(new Event(payload.reason === undefined ? DEV_RELOAD_EVENT : DEV_RECOVER_EVENT));
				break;
			case 'layout-update': {
				await waitForNavigationToSettle(navigationRuntime);
				await reloadPage(payload.documentChanged);
				break;
			}
			case 'error':
				console.error('[ecopages] HMR Error:', payload.message);
				reportBuildError(payload.message ?? 'Unknown error');
				break;
			case 'update':
				if (payload.path) {
					await applyUpdate(
						payload.path,
						{ moduleUrl: payload.moduleUrl, timestamp: payload.timestamp },
						payload.fallback,
					);
				}
				break;
			case 'css-update':
				if (payload.path) {
					refreshStylesheet(payload.path);
				}
				break;
		}
	}

	async function applyUpdate(
		path: string,
		update: { moduleUrl?: string; timestamp?: number },
		fallback?: HMRPayload[],
	) {
		const navigationRuntime = getEcoNavigationRuntime();

		await applyModuleUpdate(
			path,
			{
				getHandlers: getHmrHandlers,
				getActivePageModule,
				reloadCurrentPage: async (request) => Boolean(await navigationRuntime.reloadCurrentPage(request)),
				importModule: (url) => import(/* @vite-ignore */ url),
				waitForSettled: async () => waitForNavigationToSettle(navigationRuntime),
				reloadPage,
				findCurrentUrl,
				isDocumentLoading: () => document.readyState !== 'complete',
				isFailedDocument: () => document.querySelector(`meta[name="${DEV_FAILED_DOCUMENT_META}"]`) !== null,
				recordUpdate,
				recordUnhandledUpdate,
				graphVersion: readBrowserBuild(document),
			},
			update,
			fallback &&
				(async () => {
					for (const event of fallback) await applyEvent(event);
				}),
		);
	}

	/**
	 * @remarks
	 * Prefers a soft reload by the navigation owner and falls back to a full document reload when none handles it. The
	 * fallback goes through the recovery script, which counts it in the budget every recovery reload shares, so a page
	 * whose updates keep failing stops reloading, and says so, instead of looping. The
	 * soft reload takes the Page module from the document it fetches, whose URL the importers of the Page name too.
	 * When the document around the page changed, a full reload is the way to show it and recovers nothing, so it is not
	 * counted.
	 */
	async function reloadPage(documentChanged?: boolean) {
		const handled = await getEcoNavigationRuntime().reloadCurrentPage({
			clearCache: true,
			...(documentChanged ? { documentChanged } : {}),
		});
		if (!handled) {
			window.dispatchEvent(new Event(documentChanged ? DEV_RELOAD_EVENT : DEV_RECOVER_EVENT));
		}
	}

	async function waitForNavigationToSettle(navigationRuntime: ReturnType<typeof getEcoNavigationRuntime>) {
		if (!navigationRuntime.hasPendingNavigationTransaction()) {
			return;
		}

		await new Promise<void>((resolve) => {
			const startedAt = performance.now();
			const timeoutMs = 5_000;

			const poll = () => {
				if (!navigationRuntime.hasPendingNavigationTransaction()) {
					resolve();
					return;
				}

				if (performance.now() - startedAt >= timeoutMs) {
					resolve();
					return;
				}

				requestAnimationFrame(poll);
			};

			requestAnimationFrame(poll);
		});
	}

	/**
	 * Re-fetches the stylesheet links whose pathname is `href`, the exact href the server sent, through a `t` query.
	 *
	 * @remarks
	 * Both sides go through `URL`, so a path with a space or a non-ASCII character compares percent-encoded on both.
	 * The first refresh records the `href` the server rendered in {@link ECO_HMR_HREF_ATTRIBUTE}, so a later head
	 * update still knows the link as that one. An inline stylesheet names its `href` in the same attribute.
	 */
	function refreshStylesheet(href: string) {
		const pathname = new URL(href, location.href).pathname;
		document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]').forEach((link) => {
			const url = new URL(link.href, location.href);
			if (url.pathname !== pathname) return;
			if (!link.hasAttribute(ECO_HMR_HREF_ATTRIBUTE)) {
				link.setAttribute(ECO_HMR_HREF_ATTRIBUTE, link.getAttribute('href') ?? link.href);
			}
			url.searchParams.set('t', Date.now().toString());
			link.href = url.toString();
			console.log('[ecopages] CSS updated:', href);
		});
		document.querySelectorAll<HTMLStyleElement>(`style[${ECO_HMR_HREF_ATTRIBUTE}]`).forEach((style) => {
			const served = style.getAttribute(ECO_HMR_HREF_ATTRIBUTE)!;
			if (linkedStyles.has(style) || new URL(served, location.href).pathname !== pathname) return;
			linkInlineStylesheet(style, served);
			console.log('[ecopages] CSS updated:', href);
		});
	}

	/** The inline stylesheets that have a link in their place, which removes them once it has loaded. */
	const linkedStyles = new WeakSet<HTMLStyleElement>();

	/**
	 * Replaces an inline stylesheet by a link to the same source, which later edits refresh as any other link.
	 *
	 * @remarks
	 * The `url()`s of the served file are relative to it, so its text cannot stand in the `<style>`. The `<style>` stays
	 * until the link has loaded, so the page is never without the rules; an edit in between refreshes only the link. Both
	 * carry the same `href` attribute, and the link {@link ECO_HMR_INLINE_ATTRIBUTE}, so a navigation knows them as one
	 * stylesheet.
	 */
	function linkInlineStylesheet(style: HTMLStyleElement, href: string) {
		const link = document.createElement('link');
		for (const { name, value } of style.attributes) link.setAttribute(name, value);
		link.nonce = style.nonce;
		link.rel = 'stylesheet';
		link.setAttribute(ECO_HMR_INLINE_ATTRIBUTE, '');
		const url = new URL(href, location.href);
		url.searchParams.set('t', Date.now().toString());
		link.href = url.toString();
		link.addEventListener('load', () => style.remove(), { once: true });
		linkedStyles.add(style);
		style.after(link);
	}

	recordServerHead();
	getEcoNavigationRuntime().enableReloadStatePreservation();
	connect();
})();
