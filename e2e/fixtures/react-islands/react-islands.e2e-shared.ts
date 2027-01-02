import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, type APIRequestContext, type Page } from '@playwright/test';
import type { test as appTest } from '../../app-fixture';
import { waitForSentRequests } from '../../utils/sent-requests';

/** Collects what a broken page reports: page errors, and console errors and warnings. */
function collectReports(page: Page): string[] {
	const reports: string[] = [];
	page.on('pageerror', (error) => reports.push(error.message));
	page.on('console', (message) => {
		if (message.type() === 'error' || message.type() === 'warning') reports.push(message.text());
	});
	return reports;
}

async function expectIslandToWork(page: Page, name: string) {
	const button = page.getByTestId(name);
	const before = Number(await button.textContent());
	await expect(async () => {
		await button.click();
		expect(Number(await button.textContent())).toBeGreaterThan(before);
	}).toPass();
}

/** The id of each island label on the page, and the one React generated for it in the browser. */
async function readLabelIds(page: Page): Promise<{ server: string[]; browser: (string | null)[] }> {
	const labels = page.locator('[data-label]');
	await expect(page.locator('[data-label]:not([data-browser-id])')).toHaveCount(0);
	return {
		server: await labels.evaluateAll((elements) => elements.map((element) => element.id)),
		browser: await labels.evaluateAll((elements) =>
			elements.map((element) => element.getAttribute('data-browser-id')),
		),
	};
}

async function markDocument(page: Page) {
	await page.evaluate(() => Object.assign(window, { sameDocument: true }));
}

async function isSameDocument(page: Page): Promise<boolean> {
	return page.evaluate(() => 'sameDocument' in window);
}

/** Checks everything `name`, a Page under a policy, needs its nonce for: its styles, scripts and islands. */
async function expectPolicyPageToWork(page: Page, name: 'policy' | 'policy-next', island: string) {
	const heading = page.getByRole('heading', { name, exact: true });
	await expect(heading).toHaveCSS('letter-spacing', name === 'policy' ? '5px' : '7px');
	await expect(page.locator('html')).toHaveAttribute('data-inline', name);
	await expect(page.locator('html')).toHaveAttribute('data-file', name);
	await expectIslandToWork(page, island);
}

/**
 * Holds back the scripts whose URL matches or contains `held` from now on, until the returned function is called.
 */
async function holdScripts(page: Page, held: RegExp | string): Promise<() => void> {
	const release = Promise.withResolvers<void>();
	const isHeld = (url: string) => (typeof held === 'string' ? url.includes(held) : held.test(url));
	await page.route('**/*', async (route) => {
		const sent = route.request();
		if (sent.resourceType() === 'script' && isHeld(sent.url())) await release.promise;
		await route.fallback();
	});
	return release.resolve;
}

/**
 * Leaves out the one report a `style-src` nonce still causes: a nonce cannot allow the `style` attribute of an island
 * wrapper.
 */
function withoutStyleAttributeReports(reports: string[]): string[] {
	return reports.filter((report) => !/^(?:\[Report Only\] )?Applying inline style violates/u.test(report));
}

/** The paths of the modules a document preloads, and of those its islands name. */
async function readModules(
	request: APIRequestContext,
	url: string,
): Promise<{ preloads: string[]; islands: string[] }> {
	const html = await (await request.get(url)).text();
	const readPaths = (pattern: RegExp) =>
		Array.from(html.matchAll(pattern), ([, href]) => new URL(href!, url).pathname);
	return {
		preloads: readPaths(/<link rel="modulepreload" href="([^"]+)"/gu),
		islands: [...new Set(readPaths(/data-eco-island-module="([^"]+)"/gu))],
	};
}

/** The scripts that hold React itself, found by a name in it that no minifier changes. */
async function findScriptsWithReact(request: APIRequestContext, urls: string[]): Promise<string[]> {
	const contents = await Promise.all(urls.map(async (url) => (await request.get(url)).text()));
	return urls.filter((_url, index) => contents[index]!.includes('__CLIENT_INTERNALS_DO_NOT_USE'));
}

/**
 * @param options.hasReactRouter - Whether the app runs react-router, so React Pages hydrate and link in place.
 * @param options.isDevelopment - Whether `ecopages dev` serves the app, whose update scripts load React early.
 */
export function registerIslandTests(
	test: typeof appTest,
	options: { hasReactRouter: boolean; isDevelopment?: true },
): void {
	/**
	 * Every script, or in development the island bootstraps: the HMR client of `ecopages dev` blocks rendering, so
	 * held back the visitor would see nothing to click.
	 */
	const heldScripts = options.isDevelopment ? /island-bootstrap/u : /./u;

	test('answers the clicks made on an island before any script ran, and starts no other island', async ({
		page,
		app,
	}) => {
		const reports = collectReports(page);
		const release = await holdScripts(page, heldScripts);
		await page.goto(`${app.url}/early/`, { waitUntil: 'commit' });
		for (const name of ['early-waiting', 'early-loaded']) {
			await page.getByTestId(name).click();
			await page.getByTestId(name).click();
			await expect(page.getByTestId(name)).toHaveText('0');
		}

		release();

		await expect(page.getByTestId('early-waiting')).toHaveText('2');
		await expect(page.getByTestId('early-loaded')).toHaveText('2');
		await expect(page.getByTestId('early-untouched')).toHaveAttribute('data-mounts', '0');
		await expect(page.getByTestId('waiting-actions')).toHaveAttribute('data-mounts', '0');
		expect(reports).toEqual([]);
	});

	test('keeps what is typed into an island while its code loads, after a click before any script started it', async ({
		page,
		app,
	}) => {
		const reports = collectReports(page);
		const releaseScripts = await holdScripts(page, heldScripts);
		await page.goto(`${app.url}/early/`, { waitUntil: 'commit' });
		const field = page.getByRole('textbox', { name: 'early-search' });
		const module = await field.evaluate((element) =>
			element.closest('[data-eco-late-island-module]')!.getAttribute('data-eco-late-island-module'),
		);
		const releaseIsland = await holdScripts(page, module!);
		await field.click();
		const loading = page.waitForRequest((sent) => sent.url().includes(module!));
		releaseScripts();
		await loading;

		await field.pressSequentially('shoes');
		await field.press('Enter');
		await expect(page.getByTestId('early-search')).toBeEmpty();
		releaseIsland();

		await expect(page.getByTestId('early-search')).toHaveText('shoes');
		await expect(field).toHaveValue('shoes');
		expect(reports).toEqual([]);
	});

	for (const name of ['waiting-actions', 'loaded-actions']) {
		test(`runs a link, a submit button and a checkbox clicked before their island once: ${name}`, async ({
			page,
			app,
		}) => {
			const reports = collectReports(page);
			const loads: string[] = [];
			page.on('request', (sent) => {
				if (sent.resourceType() === 'document' && sent.frame() !== page.mainFrame())
					loads.push(new URL(sent.url()).search);
			});
			const release = await holdScripts(page, heldScripts);
			await page.goto(`${app.url}/early/`, { waitUntil: 'commit' });
			const checkbox = page.getByRole('checkbox', { name: `check ${name}` });

			await page.getByRole('link', { name: `link ${name}` }).click();
			await page.getByRole('button', { name: `submit ${name}` }).click();
			await checkbox.click();
			await page.getByTestId(`${name}-count`).dblclick();
			await expect.poll(() => loads.length).toBe(2);
			release();

			await expect(page.getByTestId(`${name}-count`)).toHaveText('2');
			await waitForSentRequests(page);
			await expect(checkbox).toBeChecked();
			expect(loads.sort()).toEqual([`?linked=${name}`, `?submitted=${name}`]);
			expect(reports).toEqual([]);
		});
	}

	test('records clicks only on a Page with a React island', async ({ request, app }) => {
		const read = async (path: string) => (await request.get(`${app.url}${path}`)).text();

		expect(await read('/early/')).toContain('data-eco-script-id="ecopages-early-clicks"');
		for (const path of ['/plain/', '/plain-react/']) {
			expect(await read(path)).not.toContain('ecopages-early-clicks');
		}
	});

	test('records them with the script whose hash the docs give for a policy', async ({ request, app }) => {
		const html = await (await request.get(`${app.url}/early/`)).text();
		const script = /<script[^>]*data-eco-script-id="ecopages-early-clicks"[^>]*>([^]*?)<\/script>/u.exec(html)![1]!;
		const docs = readFileSync(
			new URL('../../../apps/docs/src/content/docs/integrations/react/index.mdx', import.meta.url),
			'utf8',
		);

		expect(docs).toContain(`'sha256-${createHash('sha256').update(script).digest('base64')}'`);
	});

	test('records each click once after links open Pages with and without islands in place', async ({ page, app }) => {
		const open = async (name: string) => {
			await page.evaluate(
				(path) => document.body.insertAdjacentHTML('beforeend', `<a href="/${path}/">open ${path}</a>`),
				name,
			);
			await page.getByRole('link', { name: `open ${name}` }).click();
			await expect(page.getByRole('heading', { name })).toBeVisible();
		};
		const countRecorded = () =>
			page.evaluate(() => {
				const host = document.createElement('div');
				host.setAttribute('data-eco-early-clicks', '');
				document.body.append(host);
				host.click();
				host.remove();
				return (host as { ecoEarlyEvents?: unknown[] }).ecoEarlyEvents?.length ?? 0;
			});
		await page.goto(`${app.url}/plain/`, { waitUntil: 'networkidle' });
		await markDocument(page);
		expect(await countRecorded()).toBe(0);

		for (const name of ['early', 'plain', 'early']) {
			await open(name);
			expect(await countRecorded()).toBe(1);
		}

		expect(await isSameDocument(page)).toBe(true);
		await page.getByTestId('early-loaded').click();
		await expect(page.getByTestId('early-loaded')).toHaveText('1');
	});

	for (const policy of ['nonce', 'strict-dynamic']) {
		test(`records an early click under a policy that allows scripts by nonce: ${policy}`, async ({ page, app }) => {
			const reports = collectReports(page);
			const release = await holdScripts(page, heldScripts);
			await page.goto(`${app.url}/policy/?policy=${policy}`, { waitUntil: 'commit' });
			const button = page.getByTestId('policy-island');
			await button.click();

			release();

			await expect(button).toHaveText('1');
			expect(withoutStyleAttributeReports(reports)).toEqual([]);
		});
	}

	test('hydrates the islands inside a Component of another Integration on a React Page', async ({ page, app }) => {
		const reports = collectReports(page);
		await page.goto(`${app.url}/react-page/`);

		await expectIslandToWork(page, 'react-page-first');
		await expectIslandToWork(page, 'react-page-second');
		expect(reports).toEqual([]);
	});

	if (options.hasReactRouter) {
		test('hydrates them on a React Page a link opens in place', async ({ page, app }) => {
			const reports = collectReports(page);
			await page.goto(`${app.url}/react-page/`);
			await expectIslandToWork(page, 'react-page-first');
			await markDocument(page);

			await page.getByRole('link', { name: 'react-next' }).click();

			await expect(page.getByRole('heading', { name: 'react-next' })).toBeVisible();
			await expectIslandToWork(page, 'react-next-first');
			await expectIslandToWork(page, 'react-next-second');
			expect(await isSameDocument(page)).toBe(true);
			expect(reports).toEqual([]);
		});
	}

	test('hydrates a declared island inside a React component that got children on a Kita Page', async ({
		page,
		app,
	}) => {
		const reports = collectReports(page);
		await page.goto(`${app.url}/card/`);

		await expect(page.locator('[data-eco-island]')).toHaveCount(2);
		await expect(page.getByTestId('card-load')).toHaveAttribute('data-mounts', '1');
		for (const name of ['card-load', 'card-interaction']) {
			await page.getByTestId(name).click();
			await expect(page.getByTestId(name)).toHaveText('1');
			await expect(page.getByTestId(name)).toHaveAttribute('data-mounts', '1');
		}
		await expect(page.getByText('from Kita')).toBeVisible();
		expect(reports).toEqual([]);
	});

	for (const { from, to, island, router } of [
		{ from: 'plain', to: 'ids', island: 'ids-first', router: 'browser-router' },
		...(options.hasReactRouter
			? [{ from: 'plain-react', to: 'react-page', island: 'react-page-first', router: 'react-router' }]
			: []),
	]) {
		test(`hydrates the islands of a Page that ${router} opens from one without any`, async ({ page, app }) => {
			const reports = collectReports(page);
			await page.goto(`${app.url}/${from}/`);
			await expect(page.locator('script[data-eco-script-id="ecopages-react-island-bootstrap"]')).toHaveCount(0);
			await markDocument(page);

			await page.getByRole('link', { name: to, exact: true }).click();

			await expect(page.getByRole('heading', { name: to, exact: true })).toBeVisible();
			await expectIslandToWork(page, island);
			expect(await isSameDocument(page)).toBe(true);
			expect(reports).toEqual([]);
		});
	}

	test('loads no React for an island inside one that still waits', async ({ page, request, app }) => {
		const reports = collectReports(page);
		const scripts: string[] = [];
		page.on('request', (sent) => {
			if (sent.resourceType() === 'script') scripts.push(sent.url());
		});
		await page.goto(`${app.url}/waiting-card/`, { waitUntil: 'networkidle' });
		expect(scripts).not.toEqual([]);
		if (!options.isDevelopment) expect(await findScriptsWithReact(request, scripts)).toEqual([]);
		await expect(page.locator('script[data-eco-script-id="ecopages-react-island-bootstrap"]')).toHaveCount(0);
		await expect(page.getByTestId('card-in-place')).toHaveAttribute('data-mounts', '0');

		await page.getByTestId('card-in-place').click();

		await expect(page.getByTestId('card-in-place')).toHaveText('1');
		await expect(page.getByTestId('card-in-place')).toHaveAttribute('data-mounts', '1');
		expect(reports).toEqual([]);
	});

	if (options.hasReactRouter) {
		test('hydrates declared islands with the Page around them', async ({ page, app }) => {
			await page.goto(`${app.url}/waiting/`);

			for (const name of ['interaction', 'visible']) {
				await expect(page.getByTestId(name)).toHaveAttribute('data-mounts', '1');
				await page.getByTestId(name).click();
				await expect(page.getByTestId(name)).toHaveText('1');
			}
			await expect(page.locator('[data-eco-island]')).toHaveCount(0);
		});
	} else {
		test('hydrates a declared island on a React Page that does not hydrate, and nothing around it', async ({
			page,
			app,
		}) => {
			const reports = collectReports(page);
			await page.goto(`${app.url}/declared/`);

			for (const name of ['load', 'idle']) {
				await expect(page.getByTestId(name)).toHaveAttribute('data-mounts', '1');
				await page.getByTestId(name).click();
				await expect(page.getByTestId(name)).toHaveText('1');
			}
			await page.getByTestId('none').click();
			await expect(page.getByTestId('none')).toHaveText('0');
			await expect(page.getByTestId('none')).toHaveAttribute('data-mounts', '0');
			expect(reports).toEqual([]);
		});

		test('sends the same HTML for a component with and without an island option', async ({ request, app }) => {
			const html = await (await request.get(`${app.url}/declared/`)).text();
			const buttons = Array.from(html.matchAll(/<button[^>]*>.*?<\/button>/gu), ([button]) =>
				button.replace(/ data-eco-[\w-]+="[^"]*"/gu, '').replace(/data-testid="\w+"/u, ''),
			);

			expect(buttons).toHaveLength(3);
			expect(new Set(buttons).size).toBe(1);
		});

		test('loads React and an island with a trigger when the trigger fires, and keeps the first click', async ({
			page,
			request,
			app,
		}) => {
			const reports = collectReports(page);
			const scripts: string[] = [];
			page.on('request', (sent) => {
				if (sent.resourceType() === 'script') scripts.push(sent.url());
			});
			await page.goto(`${app.url}/waiting/`, { waitUntil: 'networkidle' });
			const button = page.getByTestId('interaction');
			await expect(button).toHaveAttribute('data-mounts', '0');
			const before = scripts.length;
			const islands = await page
				.locator('[data-eco-late-island-module]')
				.evaluateAll((hosts) => hosts.map((host) => host.getAttribute('data-eco-late-island-module')!));
			expect(islands).toHaveLength(2);
			expect(scripts.filter((url) => islands.some((island) => url.endsWith(island)))).toEqual([]);
			if (!options.isDevelopment) expect(await findScriptsWithReact(request, scripts)).toEqual([]);

			await button.evaluate((element: HTMLElement) => {
				element.click();
				element.click();
			});

			await expect(button).toHaveText('2');
			await expect(button).toHaveAttribute('data-mounts', '1');
			expect(scripts.length).toBeGreaterThan(before);
			await expect(page.getByTestId('visible')).toHaveAttribute('data-mounts', '0');

			await page.getByTestId('visible').scrollIntoViewIfNeeded();
			await expect(page.getByTestId('visible')).toHaveAttribute('data-mounts', '1');
			await page.getByTestId('visible').click();
			await expect(page.getByTestId('visible')).toHaveText('1');
			expect(reports).toEqual([]);
		});
	}

	/** `ecopages dev` sends a streamed Page once all of it is there, so only a start has a stream to click during. */
	if (!options.hasReactRouter && !options.isDevelopment) {
		test('answers the clicks made while a Page streams, after it ends', async ({ page, request, app }) => {
			const reports = collectReports(page);
			const gate = `gate-${crypto.randomUUID()}`;
			const release = (name: string) => request.get(`${app.url}/release?gate=${gate}&name=${name}`);
			await page.goto(`${app.url}/streamed/?gate=${gate}`, { waitUntil: 'commit' });
			const clickTwice = async (name: string) => {
				await page.getByTestId(name).click();
				await page.getByTestId(name).click();
			};

			await clickTwice('shell-waiting');
			await clickTwice('shell-loaded');
			await release('content');
			await clickTwice('late-waiting');
			await expect(page.getByText('ended')).toHaveCount(0);
			for (const name of ['shell-waiting', 'shell-loaded', 'late-waiting']) {
				await expect(page.getByTestId(name)).toHaveText('0');
			}
			await release('end');

			for (const name of ['shell-waiting', 'shell-loaded', 'late-waiting']) {
				await expect(page.getByTestId(name)).toHaveText('2');
			}
			expect(reports).toEqual([]);
		});
	}

	for (const { name, url, heading } of [
		{ name: 'again', url: '/late-links/?again', heading: 'late-links' },
		{ name: 'away', url: '/ids-next/', heading: 'ids-next' },
	]) {
		test(`follows a link inside an island once when it is clicked before the island is ready: ${name}`, async ({
			page,
			app,
		}) => {
			const reports = collectReports(page);
			await page.goto(`${app.url}/late-links/`);
			const island = page.getByTestId('links');
			const host = page.locator('[data-eco-late-island-module]', { has: island });
			const module = new URL((await host.getAttribute('data-eco-late-island-module'))!, app.url).pathname;
			const release = Promise.withResolvers<void>();
			const requested = Promise.withResolvers<void>();
			await page.route(
				({ pathname }) => pathname === module,
				async (route) => {
					requested.resolve();
					await release.promise;
					await route.continue();
				},
			);
			await page.route(`${app.url}${url}`, async (route) => {
				await requested.promise;
				await route.continue();
			});
			await markDocument(page);
			const visits: string[] = [];
			page.on('request', (sent) => {
				if (sent.url() === `${app.url}${url}`) visits.push(sent.url());
			});
			await page.evaluate(() => {
				Object.assign(window, { swaps: 0 });
				document.addEventListener('eco:after-swap', () => (window as unknown as { swaps: number }).swaps++);
			});

			await page.getByRole('link', { name, exact: true }).click();
			await expect(page).toHaveURL(`${app.url}${url}`);
			await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
			const loaded = page.waitForResponse((response) => new URL(response.url()).pathname === module);
			release.resolve();
			const islandModule = (await loaded).url();
			await page.evaluate((url) => import(url).then(() => undefined), islandModule);

			if (name === 'again') await expect(island).toHaveAttribute('data-mounts', '1');
			await waitForSentRequests(page);
			expect(visits, 'the island did not follow the link again').toHaveLength(1);
			expect(await isSameDocument(page)).toBe(true);
			expect(await page.evaluate(() => (window as unknown as { swaps: number }).swaps)).toBe(1);
			expect(reports).toEqual([]);
		});
	}

	test('hydrates an island on a Page of another Integration when it comes into view', async ({ page, app }) => {
		await page.goto(`${app.url}/late-links/`, { waitUntil: 'networkidle' });
		const button = page.getByTestId('far');
		const host = page.locator('eco-island', { has: button });
		await expect(host).toHaveCSS('display', 'contents');
		await expect(button).toHaveAttribute('data-mounts', '0');

		await button.scrollIntoViewIfNeeded();

		await expect(button).toHaveAttribute('data-mounts', '1');
		await button.click();
		await expect(button).toHaveText('1');
	});

	test('preloads the module of each island a page shows, once, and of no other island', async ({
		page,
		request,
		app,
	}) => {
		const all = await readModules(request, `${app.url}/all-islands/`);
		expect(all.islands).toHaveLength(3);
		expect(all.preloads).toEqual([...new Set(all.preloads)]);
		expect(all.preloads).toEqual(expect.arrayContaining(all.islands));

		const some = await readModules(request, `${app.url}/some-islands/`);
		expect(some.islands).toHaveLength(1);
		expect(some.preloads.filter((url) => all.islands.includes(url))).toEqual(some.islands);
		expect(await readModules(request, `${app.url}/some-islands/`)).toEqual(some);

		await page.goto(`${app.url}/some-islands/`);
		await expectIslandToWork(page, 'some');
		await page.goto(`${app.url}/all-islands/`);
		for (const name of ['all', 'all-first-extra', 'all-second-extra', 'all-third-extra'])
			await expectIslandToWork(page, name);
	});

	test('gives every island of a document ids of its own, the same in the browser', async ({ page, app }) => {
		await page.goto(`${app.url}/ids/`);

		const { server, browser } = await readLabelIds(page);

		expect(server).toHaveLength(3);
		expect(new Set(server).size).toBe(3);
		expect(browser).toEqual(server);
		await expect(page.getByRole('button', { name: 'ids-second' })).toHaveAttribute('data-testid', 'ids-second');
	});

	test('keeps the ids of a persisted island apart from those of the next Page', async ({ page, app }) => {
		await page.goto(`${app.url}/ids/`);
		await expectIslandToWork(page, 'kept');
		const kept = await page.getByTestId('kept').textContent();
		await markDocument(page);

		await page.getByRole('link', { name: 'ids-next' }).click();

		await expect(page.getByRole('heading', { name: 'ids-next' })).toBeVisible();
		expect(await isSameDocument(page)).toBe(true);
		await expect(page.getByTestId('kept')).toHaveText(kept!);
		const { server, browser } = await readLabelIds(page);
		expect(new Set(server).size).toBe(3);
		expect(browser).toEqual(server);
	});

	test('gives a Page made for one request the same ids for one URL, and others for another query', async ({
		request,
		app,
	}) => {
		const readIds = async (policy: string) => {
			const html = await (await request.get(`${app.url}/policy/?policy=${policy}`)).text();
			return Array.from(html.matchAll(/data-eco-component-id="([^"]+)"/gu), ([, id]) => id);
		};
		const ids = await readIds('nonce');

		expect(ids.length).toBeGreaterThan(0);
		expect(await readIds('nonce')).toEqual(ids);
		expect(await readIds('style')).not.toEqual(ids);
	});

	for (const policy of ['strict-dynamic', 'nonce', 'style', 'report-only']) {
		test(`runs a Page and the next one under a policy that allows tags by nonce: ${policy}`, async ({
			page,
			app,
		}) => {
			const reports = collectReports(page);
			await page.goto(`${app.url}/policy/?policy=${policy}`);
			await expectPolicyPageToWork(page, 'policy', 'policy-island');
			await markDocument(page);

			await page.getByRole('link', { name: 'policy-next' }).click();

			await expectPolicyPageToWork(page, 'policy-next', 'policy-next-island');
			expect(await isSameDocument(page)).toBe(true);
			expect(withoutStyleAttributeReports(reports)).toEqual([]);
		});

		if (options.hasReactRouter) {
			test(`runs a React Page and the next one under it: ${policy}`, async ({ page, app }) => {
				const reports = collectReports(page);
				await page.goto(`${app.url}/policy-react/?policy=${policy}`);
				await expectPolicyPageToWork(page, 'policy', 'policy-first');
				await markDocument(page);

				await page.getByRole('link', { name: 'policy-next' }).click();

				await expectPolicyPageToWork(page, 'policy-next', 'policy-next-first');
				expect(await isSameDocument(page)).toBe(true);
				expect(withoutStyleAttributeReports(reports)).toEqual([]);
			});
		}
	}

	test('loads a whole document for a link from a policy that reports to one that is enforced', async ({
		page,
		app,
	}) => {
		await page.goto(`${app.url}/policy/?policy=report-only`);
		await expectPolicyPageToWork(page, 'policy', 'policy-island');
		await markDocument(page);
		await page
			.getByRole('link', { name: 'policy-next' })
			.evaluate((link: HTMLAnchorElement) => (link.href = '/policy-next/?policy=nonce'));

		await page.getByRole('link', { name: 'policy-next' }).click();

		await expectPolicyPageToWork(page, 'policy-next', 'policy-next-island');
		expect(await isSameDocument(page)).toBe(false);
	});

	test('loads a whole document for a link into or out of a policy', async ({ page, app }) => {
		await page.goto(`${app.url}/ids/`);
		await expectIslandToWork(page, 'ids-first');
		await markDocument(page);

		const [intoPolicy] = await Promise.all([
			page.waitForResponse((response) => response.request().isNavigationRequest()),
			page.getByRole('link', { name: 'policy', exact: true }).click(),
		]);

		expect(intoPolicy.headers()['content-security-policy']).toContain("'nonce-");
		await expectPolicyPageToWork(page, 'policy', 'policy-island');
		expect(await isSameDocument(page)).toBe(false);

		await markDocument(page);
		await page.getByRole('link', { name: 'ids', exact: true }).click();
		await expect(page.getByRole('heading', { name: 'ids', exact: true })).toBeVisible();
		await expectIslandToWork(page, 'ids-first');
		expect(await isSameDocument(page)).toBe(false);
	});
}
