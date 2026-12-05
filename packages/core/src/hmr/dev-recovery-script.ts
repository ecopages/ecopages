import { BROWSER_BUILD_META } from '../client/navigation-attributes.ts';
import { DEV_TRANSFORM_URL_PREFIX, GRAPH_VERSION_PARAM } from './hmr-asset-paths.ts';

/** The URL of the classic script that recovers a document whose Browser Runtime was refused; see {@link DEV_RECOVERY_SCRIPT}. */
export const DEV_RECOVERY_SCRIPT_URL = `${DEV_TRANSFORM_URL_PREFIX}/@recover.js`;

/** The URL that answers with the vendor graph version a document rendered now is stamped with. */
export const DEV_BUILD_VERSION_URL = `${DEV_TRANSFORM_URL_PREFIX}/@build`;

/** The attribute that marks what the dev server added to a document, so adding it again is a no-op. */
export const DEV_INJECTED_ATTRIBUTE = 'data-eco-dev';

/** The `sessionStorage` key of the times this tab reloaded to recover, which the HMR client clears once it connects. */
export const DEV_RECOVERY_STORAGE_KEY = 'eco-dev-recovery-reloads';

/** How long reloads count against {@link DEV_RECOVERY_RELOAD_LIMIT}, in milliseconds. */
export const DEV_RECOVERY_WINDOW_MS = 30_000;

/** How many times a tab reloads to recover inside {@link DEV_RECOVERY_WINDOW_MS} before it stops and says so. */
export const DEV_RECOVERY_RELOAD_LIMIT = 3;

/** The delay before the first recovery reload, in milliseconds; each reload inside the window doubles it. */
export const DEV_RECOVERY_BASE_DELAY_MS = 150;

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
	storage: Pick<Storage, 'getItem' | 'setItem'> | null;
	fetch: (url: string, init: { cache: 'no-store' }) => Promise<{ ok: boolean; text(): Promise<string> }>;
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
 * which the console already shows, and the tab is left alone. Reloads are counted in `sessionStorage`: a tab reloads
 * at most {@link DEV_RECOVERY_RELOAD_LIMIT} times in {@link DEV_RECOVERY_WINDOW_MS}, with a doubling delay, so a
 * graph that keeps moving ends in a message instead of a loop.
 *
 * It is a classic script with no imports, so a Content Security Policy that allows `'self'` scripts allows it.
 */
export const DEV_RECOVERY_SOURCE = `function (env) {
	var scheduled = false;
	function recentReloads(now) {
		var times = [];
		try { times = JSON.parse(env.storage.getItem(${JSON.stringify(DEV_RECOVERY_STORAGE_KEY)}) || '[]'); } catch (error) { times = []; }
		if (!Array.isArray(times)) return [];
		return times.filter(function (time) { return typeof time === 'number' && now - time < ${DEV_RECOVERY_WINDOW_MS}; });
	}
	function reloadOnce() {
		if (scheduled) return;
		if (env.storage === null) {
			env.log.warn('[ecopages] This page loaded an outdated build and sessionStorage is unavailable, so it will not reload on its own. Reload it.');
			return;
		}
		var now = env.now();
		var times = recentReloads(now);
		if (times.length >= ${DEV_RECOVERY_RELOAD_LIMIT}) {
			env.log.error('[ecopages] This page loaded an outdated build ${DEV_RECOVERY_RELOAD_LIMIT} times in a row, so it stopped reloading. Reload it once the dev server is quiet.');
			return;
		}
		scheduled = true;
		times.push(now);
		try { env.storage.setItem(${JSON.stringify(DEV_RECOVERY_STORAGE_KEY)}, JSON.stringify(times)); } catch (error) {}
		env.setTimeout(env.reload, ${DEV_RECOVERY_BASE_DELAY_MS} * Math.pow(2, times.length - 1));
	}
	function check() {
		var meta = env.document.querySelector('meta[name="${BROWSER_BUILD_META}"]');
		var held = meta ? meta.getAttribute('content') : null;
		if (!held) return;
		env.fetch(${JSON.stringify(DEV_BUILD_VERSION_URL)}, { cache: 'no-store' }).then(
			function (response) { return response.ok ? response.text() : null; }
		).then(function (current) {
			if (current !== null && current.trim() !== held) reloadOnce();
		}, function () {});
	}
	env.window.addEventListener('error', function (event) {
		var target = event.target;
		if (target && target.tagName === 'SCRIPT' && typeof target.src === 'string' && /[?&]${GRAPH_VERSION_PARAM}=/.test(target.src)) check();
	}, true);
}`;

/** The script the server answers {@link DEV_RECOVERY_SCRIPT_URL} with: {@link DEV_RECOVERY_SOURCE} applied to the page. */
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
