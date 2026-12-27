import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import {
	createDevRecoveryScript,
	DEV_BUILD_VERSION_URL,
	DEV_CONFIRM_EVENT,
	DEV_RECOVER_EVENT,
	DEV_RELOAD_EVENT,
	DEV_RELOAD_RETRY_MAX_MS,
	DEV_RELOAD_RETRY_MS,
	DEV_STALE_DOCUMENT_META,
	DEV_RECOVERY_RELOAD_LIMIT,
	DEV_RECOVERY_SOURCE,
	DEV_RECOVERY_STORAGE_KEY,
	DEV_RECOVERY_WINDOW_MS,
	type DevRecoveryEnvironment,
} from './dev-recovery-script.ts';

type ErrorListener = (event: { target: unknown }) => void;

function createBrowser(
	options: {
		held?: string | null;
		current?: string | null;
		storage?: boolean;
		writable?: boolean;
		moduleStatus?: number;
		stale?: boolean;
		seed?: string;
	} = {},
) {
	const {
		held = 'p.1',
		current = 'p.2',
		storage = true,
		writable = true,
		moduleStatus = 200,
		stale = false,
		seed,
	} = options;
	let listener: ErrorListener | undefined;
	let recover: (() => void) | undefined;
	let confirm: (() => void) | undefined;
	let reload: (() => void) | undefined;
	let capture: boolean | undefined;
	const values = new Map<string, string>();
	if (seed !== undefined) values.set(DEV_RECOVERY_STORAGE_KEY, seed);
	const timers: { callback: () => void; delay: number }[] = [];
	let time = 1_000;
	const env: DevRecoveryEnvironment = {
		window: {
			addEventListener: ((type: string, handler: ErrorListener, useCapture?: boolean) => {
				if (type === 'error') {
					listener = handler;
					capture = useCapture;
				}
				if (type === DEV_RECOVER_EVENT) recover = handler as unknown as () => void;
				if (type === DEV_CONFIRM_EVENT) confirm = handler as unknown as () => void;
				if (type === DEV_RELOAD_EVENT) reload = handler as unknown as () => void;
			}) as Window['addEventListener'],
		},
		document: {
			querySelector: (selector: string) => {
				if (selector.includes(DEV_STALE_DOCUMENT_META)) return stale ? ({} as Element) : null;
				return held === null ? null : ({ getAttribute: () => held } as unknown as Element);
			},
		},
		storage: storage
			? {
					getItem: (key) => values.get(key) ?? null,
					setItem: (key, value) => {
						if (!writable) throw new Error('quota');
						values.set(key, value);
					},
					removeItem: (key) => void values.delete(key),
				}
			: null,
		fetch: vi.fn(async (url: string) => {
			if (current === null) throw new Error('offline');
			if (url !== DEV_BUILD_VERSION_URL)
				return { ok: moduleStatus < 400, status: moduleStatus, headers: new Headers(), text: async () => '' };
			return { ok: true, status: 200, headers: new Headers(), text: async () => `${current}\n` };
		}),
		setTimeout: (callback, delay) => void timers.push({ callback, delay }),
		now: () => time,
		reload: vi.fn(),
		log: { error: vi.fn(), warn: vi.fn() },
	};
	const start = vm.runInNewContext(`(${DEV_RECOVERY_SOURCE})`) as (env: DevRecoveryEnvironment) => void;
	start(env);
	const script = (src: string) => ({ tagName: 'SCRIPT', src });
	return {
		env,
		values,
		timers,
		capture: () => capture,
		recover: () => recover?.(),
		confirm: () => confirm?.(),
		reload: () => reload?.(),
		fail: async (target: unknown) => {
			listener!({ target });
			await new Promise((resolve) => setImmediate(resolve));
		},
		script,
		advance: (ms: number) => void (time += ms),
		runTimers: async () => {
			timers.splice(0).forEach(({ callback }) => callback());
			await new Promise((resolve) => setImmediate(resolve));
		},
	};
}

describe('the recovery script of a dev document', () => {
	it('listens in the capture phase, since a refused script reports error on its element and not on the document', () => {
		expect(createBrowser().capture()).toBe(true);
	});

	it('reloads the tab when a script naming a graph version is refused and the server holds another version', async () => {
		const browser = createBrowser();

		await browser.fail(browser.script('/assets/vendors/hmr-client.abc.js?g=p.1'));

		expect(browser.env.fetch).toHaveBeenCalledWith(DEV_BUILD_VERSION_URL, { cache: 'no-store' });
		expect(browser.timers).toHaveLength(1);
		await browser.runTimers();
		expect(browser.env.reload).toHaveBeenCalledTimes(1);
	});

	it('reloads only once the dev server answers again, when the server asks for a reload while it is away', async () => {
		const browser = createBrowser();
		const fetch = vi.mocked(browser.env.fetch);
		fetch.mockRejectedValue(new TypeError('Failed to fetch'));

		browser.reload();
		const delays: number[] = [];
		for (let attempt = 0; attempt < 6; attempt += 1) {
			delays.push(browser.timers[0]!.delay);
			await browser.runTimers();
		}

		expect(browser.env.reload).not.toHaveBeenCalled();
		expect(delays).toEqual([0, DEV_RELOAD_RETRY_MS, 200, 400, 800, DEV_RELOAD_RETRY_MAX_MS]);
		expect(fetch).toHaveBeenLastCalledWith(DEV_BUILD_VERSION_URL, { cache: 'no-store' });

		fetch.mockResolvedValue({ ok: false, status: 503, headers: new Headers(), text: async () => '' });
		await browser.runTimers();

		expect(browser.env.reload).toHaveBeenCalledTimes(1);
		expect(browser.values.has(DEV_RECOVERY_STORAGE_KEY)).toBe(false);
	});

	it('keeps waiting while a dev server that is stopping for a restart answers, and reloads once the next one does', async () => {
		const browser = createBrowser();
		const fetch = vi.mocked(browser.env.fetch);
		const draining = { ok: false, status: 503, headers: new Headers({ 'Retry-After': '1' }), text: async () => '' };
		fetch.mockResolvedValueOnce(draining).mockResolvedValueOnce(draining);

		browser.reload();
		await browser.runTimers();
		await browser.runTimers();
		expect(browser.env.reload).not.toHaveBeenCalled();

		await browser.runTimers();
		expect(browser.env.reload).toHaveBeenCalledTimes(1);
	});

	it('reloads on an answer that carries Retry-After with a status other than 503', async () => {
		const browser = createBrowser();
		vi.mocked(browser.env.fetch).mockResolvedValueOnce({
			ok: true,
			status: 200,
			headers: new Headers({ 'Retry-After': '1' }),
			text: async () => '',
		});

		browser.reload();
		await browser.runTimers();

		expect(browser.env.reload).toHaveBeenCalledTimes(1);
	});

	it('waits for the dev server to answer before a recovery reload too', async () => {
		const browser = createBrowser();
		browser.recover();
		vi.mocked(browser.env.fetch).mockRejectedValueOnce(new TypeError('Failed to fetch'));

		await browser.runTimers();
		expect(browser.env.reload).not.toHaveBeenCalled();
		await browser.runTimers();

		expect(browser.env.reload).toHaveBeenCalledTimes(1);
	});

	it('leaves the tab alone when the server holds the version the document holds', async () => {
		const browser = createBrowser({ current: 'p.1' });

		await browser.fail(browser.script('/assets/vendors/hmr-client.abc.js?g=p.1'));

		expect(browser.timers).toHaveLength(0);
		expect(browser.env.reload).not.toHaveBeenCalled();
	});

	it('reloads the tab when the server holds its version and still refuses the module that failed with a 409', async () => {
		const browser = createBrowser({ current: 'p.1', moduleStatus: 409 });

		await browser.fail(browser.script('/assets/__eco_dev__/page.js?v=3&g=p.1'));

		expect(browser.env.fetch).toHaveBeenCalledWith('/assets/__eco_dev__/page.js?v=3&g=p.1', { cache: 'no-store' });
		expect(browser.timers).toHaveLength(1);
	});

	it('leaves the tab alone when the module that failed is served on the second request', async () => {
		const browser = createBrowser({ current: 'p.1', moduleStatus: 200 });

		await browser.fail(browser.script('/assets/__eco_dev__/page.js?v=3&g=p.1'));

		expect(browser.timers).toHaveLength(0);
	});

	it('counts a reload the HMR client asks for with the same budget as its own', async () => {
		const delays: number[] = [];
		const values = new Map<string, string>();
		for (let round = 0; round <= DEV_RECOVERY_RELOAD_LIMIT; round += 1) {
			const browser = createBrowser();
			for (const [key, value] of values) browser.values.set(key, value);
			if (round % 2 === 0) browser.recover();
			else await browser.fail(browser.script('/assets/vendors/a.js?g=p.1'));
			if (browser.timers[0]) delays.push(browser.timers[0].delay);
			else expect(browser.env.log.error).toHaveBeenCalledWith(expect.stringContaining('stopped reloading'));
			for (const [key, value] of browser.values) values.set(key, value);
		}

		expect(delays).toEqual([150, 300, 600]);
	});

	it('does not reload when the count of its reloads cannot be written', async () => {
		const browser = createBrowser({ writable: false });

		await browser.fail(browser.script('/assets/vendors/a.js?g=p.1'));
		browser.recover();

		expect(browser.timers).toHaveLength(0);
		expect(browser.env.log.warn).toHaveBeenCalledWith(expect.stringContaining('cannot be counted'));
	});

	it('reloads at once, within its budget, a document the server marked as made while the graph moved', () => {
		const browser = createBrowser({ stale: true });

		expect(browser.timers).toHaveLength(1);
		expect(browser.timers[0]!.delay).toBe(150);
		expect(browser.values.get(DEV_RECOVERY_STORAGE_KEY)).toBeDefined();
	});

	it('stops reloading a marked document once the budget is spent, and says so', () => {
		const spent = createBrowser({ stale: true, seed: JSON.stringify([1_000, 1_000, 1_000]) });

		expect(spent.timers).toHaveLength(0);
		expect(spent.env.log.error).toHaveBeenCalledWith(expect.stringContaining('stopped reloading'));
	});

	it('forgets the reloads it counted when the HMR client confirms the version of the document', () => {
		const browser = createBrowser();
		browser.values.set(DEV_RECOVERY_STORAGE_KEY, JSON.stringify([100, 200]));

		browser.confirm();

		expect(browser.values.has(DEV_RECOVERY_STORAGE_KEY)).toBe(false);
	});

	it('keeps the count of a reload it has scheduled when a confirmation of the version arrives late', async () => {
		const browser = createBrowser();
		await browser.fail(browser.script('/assets/vendors/a.js?g=p.1'));
		expect(browser.timers).toHaveLength(1);

		browser.confirm();

		expect(browser.values.has(DEV_RECOVERY_STORAGE_KEY)).toBe(true);
	});

	it.each([
		['no server listens', () => Promise.reject(new TypeError('Failed to fetch'))],
		[
			'the server is stopping for a restart',
			async () => ({
				ok: false,
				status: 503,
				headers: new Headers({ 'Retry-After': '1' }),
				text: async () => '',
			}),
		],
	])('reloads once the next server answers when a script fails because %s', async (_name, answer) => {
		const browser = createBrowser();
		const fetch = vi.mocked(browser.env.fetch);
		fetch.mockImplementationOnce(answer).mockImplementationOnce(answer);

		await browser.fail(browser.script('/assets/vendors/hmr-client.abc.js?g=p.1'));
		await browser.runTimers();
		expect(browser.env.reload).not.toHaveBeenCalled();
		await browser.runTimers();

		expect(browser.env.reload).toHaveBeenCalledTimes(1);
	});

	it('leaves the tab alone when the version cannot be read', async () => {
		const failing = createBrowser();
		vi.mocked(failing.env.fetch).mockResolvedValueOnce({
			ok: false,
			status: 500,
			headers: new Headers(),
			text: async () => '',
		});
		await failing.fail(failing.script('/assets/__eco_dev__/a.js?v=1&g=p.1'));
		const unversioned = createBrowser({ held: null });
		await unversioned.fail(unversioned.script('/assets/__eco_dev__/a.js?v=1&g=p.1'));

		expect(failing.timers).toHaveLength(0);
		expect(unversioned.timers).toHaveLength(0);
	});

	it('ignores a failure that is not a script of a versioned URL', async () => {
		const browser = createBrowser();

		await browser.fail(browser.script('/assets/other.js'));
		await browser.fail({ tagName: 'IMG', src: '/a.png?g=p.1' });
		await browser.fail(undefined);

		expect(browser.env.fetch).not.toHaveBeenCalled();
	});

	it('asks once for the many scripts of one document that are refused together', async () => {
		const browser = createBrowser();

		await browser.fail(browser.script('/assets/vendors/a.js?g=p.1'));
		await browser.fail(browser.script('/assets/vendors/b.js?g=p.1'));

		expect(browser.timers).toHaveLength(1);
	});

	it('doubles the delay of each reload and stops after the limit, saying so', async () => {
		const delays: number[] = [];
		const values = new Map<string, string>();
		for (let round = 0; round <= DEV_RECOVERY_RELOAD_LIMIT; round += 1) {
			const browser = createBrowser();
			for (const [key, value] of values) browser.values.set(key, value);
			await browser.fail(browser.script('/assets/vendors/a.js?g=p.1'));
			if (browser.timers[0]) delays.push(browser.timers[0].delay);
			else expect(browser.env.log.error).toHaveBeenCalledWith(expect.stringContaining('stopped reloading'));
			for (const [key, value] of browser.values) values.set(key, value);
		}

		expect(delays).toEqual([150, 300, 600]);
	});

	it('counts only the reloads of the last window', async () => {
		const first = createBrowser();
		first.values.set(DEV_RECOVERY_STORAGE_KEY, JSON.stringify([100, 200, 300]));
		first.advance(DEV_RECOVERY_WINDOW_MS);

		await first.fail(first.script('/assets/vendors/a.js?g=p.1'));

		expect(first.timers).toHaveLength(1);
		expect(first.timers[0]!.delay).toBe(150);
	});

	it('never reloads on its own where sessionStorage is denied', async () => {
		const browser = createBrowser({ storage: false });

		await browser.fail(browser.script('/assets/vendors/a.js?g=p.1'));

		expect(browser.timers).toHaveLength(0);
		expect(browser.env.log.warn).toHaveBeenCalledWith(expect.stringContaining('sessionStorage is unavailable'));
	});

	it('is served as a classic script that applies the function to the page', () => {
		const script = createDevRecoveryScript();

		expect(script).toContain(DEV_RECOVERY_SOURCE);
		expect(script).not.toMatch(/^\s*(import|export)\b/mu);
		expect(() => new vm.Script(script)).not.toThrow();
	});
});
