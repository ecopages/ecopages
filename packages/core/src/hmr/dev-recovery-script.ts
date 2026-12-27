import { BROWSER_BUILD_META } from '../client/navigation-attributes.ts';
import {
	DEV_BUILD_VERSION_URL,
	DEV_CONFIRM_EVENT,
	DEV_RECOVER_EVENT,
	DEV_RELOAD_EVENT,
} from './dev-recovery-events.ts';
import { DEV_TRANSFORM_URL_PREFIX, GRAPH_VERSION_PARAM } from './hmr-asset-paths.ts';

export { DEV_BUILD_VERSION_URL, DEV_CONFIRM_EVENT, DEV_RECOVER_EVENT, DEV_RELOAD_EVENT };

/** The URL of the classic script that recovers a document whose Browser Runtime was refused; see {@link DEV_RECOVERY_SCRIPT}. */
export const DEV_RECOVERY_SCRIPT_URL = `${DEV_TRANSFORM_URL_PREFIX}/@recover.js`;

/** The attribute that marks what the dev server added to a document, so adding it again is a no-op. */
export const DEV_INJECTED_ATTRIBUTE = 'data-eco-dev';

/**
 * The `sessionStorage` key of the times this tab reloaded to recover, which the HMR client clears once the server
 * confirms the version of the document.
 */
export const DEV_RECOVERY_STORAGE_KEY = 'eco-dev-recovery-reloads';

/** The `<meta>` of an error document the server sent because the vendor graph moved while the page was made. */
export const DEV_STALE_DOCUMENT_META = 'eco-dev-stale';

/** How long reloads count against {@link DEV_RECOVERY_RELOAD_LIMIT}, in milliseconds. */
export const DEV_RECOVERY_WINDOW_MS = 30_000;

/** How many times a tab reloads to recover inside {@link DEV_RECOVERY_WINDOW_MS} before it stops and says so. */
export const DEV_RECOVERY_RELOAD_LIMIT = 3;

/** The delay before the first recovery reload, in milliseconds; each reload inside the window doubles it. */
export const DEV_RECOVERY_BASE_DELAY_MS = 150;

/** The delay before a reload asks the dev server again when it did not answer, in milliseconds; each retry doubles it. */
export const DEV_RELOAD_RETRY_MS = 100;

/** The longest delay between two retries of a reload that waits for the dev server, in milliseconds. */
export const DEV_RELOAD_RETRY_MAX_MS = 1_000;

/**
 * The browser an {@link DEV_RECOVERY_SOURCE} instance acts on, so a test can give it a fake.
 *
 * @remarks
 * `storage` is `null` where the browser denies `sessionStorage`; the script then never reloads on its own, since it
 * could not tell a recovery from a loop.
 */
export type DevRecoveryEnvironment = {
	window: Pick<Window, 'addEventListener'>;
	document: Pick<Document, 'querySelector'>;
	storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
	fetch: (
		url: string,
		init: { cache: 'no-store' },
	) => Promise<{ ok: boolean; status: number; headers: Pick<Headers, 'has'>; text(): Promise<string> }>;
	setTimeout: (callback: () => void, delay: number) => unknown;
	now: () => number;
	reload: () => void;
	log: Pick<Console, 'error' | 'warn'>;
};

/**
 * The source of the recovery function of a document, as a function expression that takes a {@link DevRecoveryEnvironment}.
 *
 * @remarks
 * A document of a vendor graph the server has since replaced is refused with `409` on every module of its Browser
 * Runtime, the HMR client included, and a refused module script fires `error` on its element, whichever module of
 * its graph was refused. The HMR client cannot recover the document then, since it never ran, so this script runs
 * ahead of it. It listens in the capture phase, because `error` does not bubble from a script element, for a script
 * whose URL names a graph version, and asks the server for the version a document rendered now holds. A different
 * version means the document is outdated, and the tab reloads; the same version means the failure has another cause,
 * which the console already shows, and the tab is left alone. A server that cannot be reached, or that is stopping
 * for a restart, is why the script failed: the tab reloads once the next server answers. A dev module script refused with `409` for a version
 * the module no longer has is asked for again, and a `409` the second time reloads the tab as well. The HMR client
 * asks for the same reload with {@link DEV_RECOVER_EVENT} when the server says the document holds an outdated
 * build or missed a change, so every reload that recovers a page shares one budget. Reloads are counted in
 * `sessionStorage`: a tab reloads at most {@link DEV_RECOVERY_RELOAD_LIMIT} times in
 * {@link DEV_RECOVERY_WINDOW_MS}, with a doubling delay, so a graph that keeps moving ends in a message instead of a loop. A tab whose count cannot be written does not
 * reload on its own, since it could not tell a recovery from a loop. The HMR client ends the count with
 * {@link DEV_CONFIRM_EVENT} once the server names the version of the document, and the script keeps it while a reload
 * it scheduled is pending. An error document the server sent because the graph moved while the page was made carries
 * {@link DEV_STALE_DOCUMENT_META}, and the script reloads it at once, within the same budget.
 *
 * The script also runs the reload the server asks for on purpose, which the HMR client hands it with
 * {@link DEV_RELOAD_EVENT} and which is not counted. No reload leaves the document before the dev server answers
 * {@link DEV_BUILD_VERSION_URL}: a tab that navigates while the server restarts lands on the browser's connection
 * error page, which runs no script and never recovers. A request that fails is retried after
 * {@link DEV_RELOAD_RETRY_MS}, doubling up to {@link DEV_RELOAD_RETRY_MAX_MS}, for as long as the server is away, and
 * so is a 503 that carries `Retry-After`, which a dev server that is stopping for a restart sends with its 503. Any
 * other answer counts, an error status included, since the CLI supervisor's error page reloads itself once a dev
 * server runs again.
 *
 * It is a classic script with no imports. A document carries it inline, since a dev server that restarts right after
 * it sent the document refuses every request the document makes, one for this script included. Under a Content
 * Security Policy that does not allow the inline tag, the document loads it from {@link DEV_RECOVERY_SCRIPT_URL}.
 */
export const DEV_RECOVERY_SOURCE = `function (env) {
	var scheduled = false;
	function isStopping(response) { return response.status === 503 && response.headers.has('Retry-After'); }
	function reloadWhenAnswered(delay, retry) {
		function again() { reloadWhenAnswered(retry, Math.min(retry * 2, ${DEV_RELOAD_RETRY_MAX_MS})); }
		env.setTimeout(function () {
			env.fetch(${JSON.stringify(DEV_BUILD_VERSION_URL)}, { cache: 'no-store' }).then(function (response) {
				if (isStopping(response)) again();
				else env.reload();
			}, again);
		}, delay);
	}
	function recentReloads(now) {
		var times = [];
		try { times = JSON.parse(env.storage.getItem(${JSON.stringify(DEV_RECOVERY_STORAGE_KEY)}) || '[]'); } catch (error) { times = []; }
		if (!Array.isArray(times)) return [];
		return times.filter(function (time) { return typeof time === 'number' && now - time < ${DEV_RECOVERY_WINDOW_MS}; });
	}
	function reloadOnce() {
		if (scheduled) return;
		if (env.storage === null) {
			env.log.warn('[ecopages] This page is out of date and sessionStorage is unavailable, so it will not reload on its own. Reload it.');
			return;
		}
		var now = env.now();
		var times = recentReloads(now);
		if (times.length >= ${DEV_RECOVERY_RELOAD_LIMIT}) {
			env.log.error('[ecopages] This page reloaded ${DEV_RECOVERY_RELOAD_LIMIT} times in a row to recover, so it stopped reloading. Reload it once the dev server is quiet.');
			return;
		}
		times.push(now);
		try {
			env.storage.setItem(${JSON.stringify(DEV_RECOVERY_STORAGE_KEY)}, JSON.stringify(times));
		} catch (error) {
			env.log.warn('[ecopages] This page is out of date and its reloads cannot be counted, so it will not reload on its own. Reload it.');
			return;
		}
		scheduled = true;
		reloadWhenAnswered(${DEV_RECOVERY_BASE_DELAY_MS} * Math.pow(2, times.length - 1), ${DEV_RELOAD_RETRY_MS});
	}
	function check(src) {
		var meta = env.document.querySelector('meta[name="${BROWSER_BUILD_META}"]');
		var held = meta ? meta.getAttribute('content') : null;
		if (!held) return;
		env.fetch(${JSON.stringify(DEV_BUILD_VERSION_URL)}, { cache: 'no-store' }).then(function (response) {
			if (isStopping(response)) return reloadOnce();
			if (!response.ok) return;
			return response.text().then(function (current) {
				if (current.trim() !== held) return reloadOnce();
				return env.fetch(src, { cache: 'no-store' }).then(function (module) {
					if (module.status === 409) reloadOnce();
				});
			});
		}, reloadOnce).then(undefined, function () {});
	}
	env.window.addEventListener('error', function (event) {
		var target = event.target;
		if (target && target.tagName === 'SCRIPT' && typeof target.src === 'string' && /[?&]${GRAPH_VERSION_PARAM}=/.test(target.src)) check(target.src);
	}, true);
	env.window.addEventListener(${JSON.stringify(DEV_RECOVER_EVENT)}, reloadOnce);
	env.window.addEventListener(${JSON.stringify(DEV_RELOAD_EVENT)}, function () {
		if (scheduled) return;
		scheduled = true;
		reloadWhenAnswered(0, ${DEV_RELOAD_RETRY_MS});
	});
	env.window.addEventListener(${JSON.stringify(DEV_CONFIRM_EVENT)}, function () {
		if (scheduled || env.storage === null) return;
		try { env.storage.removeItem(${JSON.stringify(DEV_RECOVERY_STORAGE_KEY)}); } catch (error) {}
	});
	if (env.document.querySelector('meta[name="${DEV_STALE_DOCUMENT_META}"]')) reloadOnce();
}`;

/**
 * The tag that adds the recovery script to a document: loaded from `src`, or inline without one.
 *
 * @remarks
 * Both forms carry one `data-eco-script-id`, so a client navigation between a document with one form and a document
 * with the other never runs the script a second time.
 *
 * @param attributes - Further attributes, each after a space.
 */
export function createDevRecoveryTag(attributes: string, src?: string): string {
	const identity = `data-eco-script-id="eco-dev-recovery"${attributes}`;
	return src === undefined
		? `<script ${identity}>${createDevRecoveryScript()}</script>`
		: `<script src="${src}" ${identity}></script>`;
}

/**
 * The recovery script of a document, inline or answered at {@link DEV_RECOVERY_SCRIPT_URL}:
 * {@link DEV_RECOVERY_SOURCE} applied to the page.
 */
export function createDevRecoveryScript(): string {
	return `(${DEV_RECOVERY_SOURCE})({
	window: window,
	document: document,
	storage: (function () { try { return window.sessionStorage; } catch (error) { return null; } })(),
	fetch: function (url, init) { return window.fetch(url, init); },
	setTimeout: function (callback, delay) { return window.setTimeout(callback, delay); },
	now: function () { return Date.now(); },
	reload: function () { window.location.reload(); },
	log: window.console
});
`;
}
