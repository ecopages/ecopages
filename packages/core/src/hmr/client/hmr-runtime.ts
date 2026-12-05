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
import { applyModuleUpdate, resolveActiveModuleUrl } from './module-update.ts';
import { withGraphVersion } from '../hmr-asset-paths.ts';
import { getHmrHandlerPaths, getHmrHandlers } from './hmr-handler-registry.ts';
import { getActivePageModule, setHmrConnected } from './hmr-session.ts';
import { recordHmrUpdateBatch } from './hmr-update-batch.ts';
import { resetBuildErrors, reportBuildError } from './build-error-presentation.ts';
import { readBrowserBuild, BROWSER_BUILD_PARAM } from '../../router/client/browser-build.ts';
import { ECO_HMR_HREF_ATTRIBUTE } from '../../client/navigation-attributes.ts';

interface HMRPayload {
	type: 'reload' | 'error' | 'update' | 'css-update' | 'layout-update';
	path?: string;
	message?: string;
	timestamp?: number;
	fallback?: HMRPayload[];
	batch?: number;
}

(function () {
	let socket: WebSocket;
	let reconnectAttempts = 0;

	/**
	 * @remarks
	 * The URL carries the vendor graph version the page was rendered at, so the server tells a page rendered against
	 * an earlier vendor build to reload even when the rebuild committed before the socket opened.
	 */
	function socketUrl(): string {
		const url = new URL(`ws://${location.host}/_hmr`);
		const version = readBrowserBuild(document);
		if (version !== null) url.searchParams.set(BROWSER_BUILD_PARAM, version);
		return url.href;
	}

	function connect() {
		socket = new WebSocket(socketUrl());

		socket.addEventListener('open', () => {
			console.log('[ecopages] HMR Connected');
			setHmrConnected(true);
			reconnectAttempts = 0;
		});

		socket.addEventListener('message', async (event) => {
			try {
				const payload: HMRPayload = JSON.parse(event.data);
				await handleMessage(payload);
			} catch (e) {
				console.error('[ecopages] Invalid HMR message:', e);
			}
		});

		socket.addEventListener('close', () => {
			setHmrConnected(false);
			if (reconnectAttempts < 10) {
				setTimeout(connect, 1000 * 2 ** reconnectAttempts);
				reconnectAttempts++;
			}
		});
	}

	/**
	 * @remarks
	 * Any update clears a shown build error first. An update that fails to build re-shows it, because the
	 * server broadcasts the error while it serves the update's module request.
	 */
	async function handleMessage(payload: HMRPayload) {
		const navigationRuntime = getEcoNavigationRuntime();

		if (payload.type !== 'error') {
			resetBuildErrors();
		}
		if (payload.batch !== undefined) {
			recordHmrUpdateBatch(payload.batch);
		}

		switch (payload.type) {
			case 'reload':
				await waitForNavigationToSettle(navigationRuntime);
				location.reload();
				break;
			case 'layout-update': {
				await waitForNavigationToSettle(navigationRuntime);
				await reloadPage();
				break;
			}
			case 'error':
				console.error('[ecopages] HMR Error:', payload.message);
				reportBuildError(payload.message ?? 'Unknown error');
				break;
			case 'update':
				if (payload.path) {
					await applyUpdate(payload.path, payload.timestamp, payload.fallback);
				}
				break;
			case 'css-update':
				if (payload.path) {
					refreshStylesheet(payload.path);
				}
				break;
		}
	}

	async function applyUpdate(path: string, timestamp?: number, fallback?: HMRPayload[]) {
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
				graphVersion: readBrowserBuild(document),
			},
			timestamp,
			fallback &&
				(async () => {
					for (const event of fallback) await handleMessage(event);
				}),
		);
	}

	/**
	 * @remarks
	 * Prefers a soft reload by the navigation owner and falls back to a full document reload when none handles it. The
	 * Page module it names carries the document's vendor graph version, as an update does, so the server refuses it
	 * when the graph moved instead of serving a module of the new graph to the old document.
	 */
	async function reloadPage() {
		const navigationRuntime = getEcoNavigationRuntime();
		const activeModuleUrl = getActiveHmrModuleUrl();
		const graphVersion = readBrowserBuild(document);
		const handled = await navigationRuntime.reloadCurrentPage({
			clearCache: true,
			moduleUrl:
				activeModuleUrl !== undefined && graphVersion
					? withGraphVersion(activeModuleUrl, graphVersion)
					: activeModuleUrl,
		});
		if (!handled) {
			location.reload();
		}
	}

	function getActiveHmrModuleUrl(): string | undefined {
		return resolveActiveModuleUrl(getHmrHandlerPaths(), getActivePageModule());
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
	 * update still knows the link as that one.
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
	}

	recordServerHead();
	getEcoNavigationRuntime().enableReloadStatePreservation();
	connect();
})();
