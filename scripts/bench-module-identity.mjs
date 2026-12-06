#!/usr/bin/env node
/**
 * Measures the development and build timings the one-server-graph work is gated on.
 *
 * @remarks
 * For each app and runtime it reports the median and the interquartile range of `--runs` samples (default 5) of:
 * - `cold`: spawning `ecopages dev` until the measured route answers 200;
 * - `warm`: the measured route's response time after warm-up (median of 20 requests per run);
 * - `visit-all`: requesting, once each, every route a crawl from `/` reaches; it runs before the edits, so they
 *   happen with every route loaded, and the report counts the routes;
 * - `server-edit`: saving a visible change to a Page until the route serves it;
 * - `shared-edit`: saving a visible change to a Layout every route uses, until the route serves it;
 * - `refresh-edit`: saving a visible change to a React component a React Page renders, until the Fast Refresh
 *   refetch of that Page (a request with `x-ecopages-page-refetch`) answers 200 with it;
 * - `browser-edit`: saving a stylesheet rule until the served stylesheet holds it;
 * - `restart-edit`: saving a file the config imports, which restarts the dev process today, until the new
 *   process answers 200;
 * - `build`: `ecopages build` end to end;
 * - `start-cold`: spawning `ecopages start` on the last build until the measured route answers 200.
 *
 * Apps: `eco-commerce`, `kitchen-sink`, `docs` (apps/docs), and `generated-<pages>`, such as `generated-1000`, which
 * `scripts/generate-pages-app.mjs` writes to the OS temp folder first. A metric an app has no edit for is skipped.
 *
 * Every edit is reverted when the script exits. Run it on a quiet machine, one app at a time.
 *
 * `cold` is a cold process on warm disk caches: these persist between runs and are not cleared here. The app's
 * `.eco` (the vendor memory seeds the next dev session), its `dist` (the `build` metric writes it), the tsx
 * transform cache Node uses in `$TMPDIR/tsx-<uid>`, Bun's runtime transpiler cache and the OS file cache. The first
 * run after one of them is cleared or the app is new is therefore a different population from the runs after it:
 * clear them once before a series and read the median, or discard the first run.
 *
 * Usage: `node scripts/bench-module-identity.mjs --app eco-commerce --runtime node --metrics cold,server-edit,warm,build`
 *
 * `--dir <path>` runs the same measurements on another copy of the app, such as one installed from packed
 * tarballs, with the CLI that copy installed.
 */
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import {
	attachProcessOutput,
	stopChildProcess,
	waitForProcessExit,
} from '../playground/kitchen-sink/bench/lib/startup-bench-process.mjs';
import { generatedPageRoute, generatePagesApp } from './generate-pages-app.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(repoRoot, 'packages/ecopages/bin/cli.js');

const APPS = {
	'eco-commerce': {
		dir: 'templates/eco-commerce',
		route: '/order',
		serverEdit: {
			file: 'src/pages/order.tsx',
			find: '<h1>Your order</h1>',
			replace: (m) => `<h1>Your order ${m}</h1>`,
		},
		stylesheet: 'src/layouts/base-layout/base-layout.css',
		sharedEdit: {
			file: 'src/layouts/base-layout/base-layout.tsx',
			find: 'is a demo store built with',
			replace: (m) => `is a demo store ${m} built with`,
		},
		restartFile: 'src/lib/store.ts',
	},
	'kitchen-sink': {
		dir: 'playground/kitchen-sink',
		route: '/ecopages-jsx-hmr',
		serverEdit: {
			file: 'src/pages/ecopages-jsx-hmr.eco.tsx',
			find: '<h1>Ecopages JSX HMR baseline</h1>',
			replace: (m) => `<h1>Ecopages JSX HMR baseline ${m}</h1>`,
		},
		stylesheet: 'src/styles/tailwind.css',
		sharedEdit: {
			file: 'src/layouts/ecopages-jsx-hmr-layout.eco.tsx',
			find: 'Ecopages JSX Layout baseline',
			replace: (m) => `Ecopages JSX Layout baseline ${m}`,
		},
		restartFile: 'kitchen-sink-config.ts',
		refreshEdit: {
			route: '/react-lab',
			file: 'src/components/react-counter.react.tsx',
			find: 'data-counter-kind="react"',
			replace: (m) => `data-counter-kind="react ${m}"`,
		},
	},
	docs: {
		dir: 'apps/docs',
		route: '/docs/getting-started/installation',
		serverEdit: {
			file: 'src/pages/docs/[...slug]/index.tsx',
			find: '<section class="docs-page">',
			replace: (m) => `<section class="docs-page" data-bench="${m}">`,
		},
		stylesheet: 'src/layouts/docs-layout/docs-layout.css',
		sharedEdit: {
			file: 'src/layouts/docs-layout/docs-layout.tsx',
			find: 'aria-label="Documentation navigation"',
			replace: (m) => `aria-label="Documentation navigation ${m}"`,
		},
		restartFile: 'src/lib/docs/site-meta.ts',
	},
};

/** The bench entry of the app `scripts/generate-pages-app.mjs` writes with `pages` Pages; its first Page is measured. */
function generatedApp(pages) {
	const route = generatedPageRoute(0);
	return {
		generate: () => generatePagesApp({ pages }),
		route,
		serverEdit: {
			file: `src/pages${route}.kita.tsx`,
			find: '<h1>Generated page 0000</h1>',
			replace: (m) => `<h1>Generated page 0000 ${m}</h1>`,
		},
		stylesheet: 'src/layouts/base-layout.css',
		sharedEdit: {
			file: 'src/layouts/base-layout.kita.tsx',
			find: 'Generated layout baseline',
			replace: (m) => `Generated layout baseline ${m}`,
		},
		restartFile: 'src/lib/site.ts',
	};
}

function resolveApp(name) {
	if (Object.hasOwn(APPS, name)) return APPS[name];
	const generated = /^generated-(\d+)$/.exec(name);
	if (generated) return generatedApp(Number(generated[1]));
	throw new Error(`Unknown app ${name}. Known: ${Object.keys(APPS).join(', ')}, generated-<pages>`);
}

const { values } = parseArgs({
	options: {
		app: { type: 'string', default: 'eco-commerce' },
		runtime: { type: 'string', default: 'node' },
		metrics: { type: 'string', default: 'cold,warm,server-edit,shared-edit,browser-edit,restart-edit,build' },
		runs: { type: 'string', default: '5' },
		json: { type: 'string' },
		dir: { type: 'string' },
	},
});

const app = resolveApp(values.app);
const appDir = values.dir ? path.resolve(values.dir) : (app.generate?.() ?? path.join(repoRoot, app.dir));
const appCli = values.dir ? path.join(appDir, 'node_modules/ecopages/bin/cli.js') : cli;
const runs = Number(values.runs);
const metrics = values.metrics.split(',');

const restores = new Map();
function editFile(relativePath, transform) {
	const filePath = path.join(appDir, relativePath);
	if (!restores.has(filePath)) restores.set(filePath, readFileSync(filePath, 'utf8'));
	const next = transform(readFileSync(filePath, 'utf8'));
	writeFileSync(filePath, next);
}
function restoreAll() {
	for (const [filePath, source] of restores) writeFileSync(filePath, source);
	restores.clear();
}
for (const signal of ['SIGINT', 'SIGTERM']) {
	process.on(signal, () => {
		restoreAll();
		process.exit(130);
	});
}
process.on('exit', restoreAll);

async function freePort() {
	const server = net.createServer();
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	const { port } = server.address();
	await new Promise((resolve) => server.close(resolve));
	return port;
}

/** The `q` quantile of `samples`, interpolated linearly between the closest ranks. */
function quantile(samples, q) {
	const sorted = [...samples].sort((a, b) => a - b);
	const position = (sorted.length - 1) * q;
	const lower = Math.floor(position);
	const upper = Math.ceil(position);
	return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
}

function median(samples) {
	return quantile(samples, 0.5);
}

function runtimeArgs() {
	return ['--runtime', values.runtime];
}

function spawnCli(args, env = {}) {
	const child = spawn(process.execPath, [appCli, ...args, ...runtimeArgs()], {
		cwd: appDir,
		env: { ...process.env, ECOPAGES_LOGGER_DEBUG: 'false', ...env },
		stdio: ['ignore', 'pipe', 'pipe'],
	});
	return { child, output: attachProcessOutput(child) };
}

async function fetchText(url, headers = {}) {
	const response = await fetch(url, { headers, signal: AbortSignal.timeout(10_000) });
	return { status: response.status, text: await response.text() };
}

/** Polls `url` until `accept` holds for a response, and returns the elapsed milliseconds from `start`. */
async function pollUntil(url, accept, start, { child, output }, timeoutMs = 120_000, headers = {}) {
	const deadline = start + timeoutMs;
	while (performance.now() < deadline) {
		if (child.exitCode !== null) throw new Error(`process exited (${child.exitCode})\n${output.getOutput()}`);
		try {
			const result = await fetchText(url, headers);
			if (accept(result)) return performance.now() - start;
		} catch {
			/* booting or restarting */
		}
		await new Promise((resolve) => setTimeout(resolve, 20));
	}
	throw new Error(`timed out polling ${url}\n${output.getOutput().slice(-4000)}`);
}

async function startDev() {
	const port = await freePort();
	const base = `http://127.0.0.1:${port}`;
	const start = performance.now();
	const proc = spawnCli(['dev', '--port', String(port), '--hostname', '127.0.0.1']);
	const cold = await pollUntil(`${base}${app.route}`, (r) => r.status === 200, start, proc);
	return { ...proc, base, cold };
}

/**
 * Saves a visible change and returns the milliseconds until `route` serves it, then reverts it.
 *
 * @param headers - Sent with every request, such as the Fast Refresh refetch header.
 */
async function measureVisibleEdit(session, { file, find, replace, route = app.route }, headers = {}) {
	const marker = `eco-bench-${Date.now()}`;
	const url = `${session.base}${route}`;
	await pollUntil(url, (r) => r.status === 200, performance.now(), session, 120_000, headers);
	const start = performance.now();
	editFile(file, (source) => {
		if (!source.includes(find)) throw new Error(`${file} no longer contains ${find}`);
		return source.replace(find, replace(marker));
	});
	const elapsed = await pollUntil(
		url,
		(r) => r.status === 200 && r.text.includes(marker),
		start,
		session,
		120_000,
		headers,
	);
	restoreAll();
	await pollUntil(
		url,
		(r) => r.status === 200 && !r.text.includes(marker),
		performance.now(),
		session,
		120_000,
		headers,
	);
	return elapsed;
}

/** Request header of the refetch React Fast Refresh makes after an update (`DEV_PAGE_REFETCH_HEADER` in core). */
const PAGE_REFETCH_HEADERS = { accept: 'text/html', 'x-ecopages-page-refetch': '1' };

function decodeHref(href) {
	return href.replaceAll('&amp;', '&');
}

/**
 * Requests every route a crawl from `/` reaches, once each and one at a time.
 *
 * @remarks
 * The crawl follows same-origin `<a href>` links and reads only HTML answers for more, resolving each link against
 * the URL that answered, after any redirect. Under lazy route builds the dev server holds only the routes requested
 * so far, so the edits that follow see every route only after this.
 * @returns {Promise<{ elapsed: number, routes: number, failed: string[] }>} `failed` lists answers of 400 or more,
 * such as a broken link, which the route count includes.
 */
async function visitAllRoutes(session) {
	const start = performance.now();
	const seen = new Set(['/']);
	const queue = ['/'];
	const failed = [];
	while (queue.length > 0) {
		const route = queue.shift();
		const response = await fetch(new URL(route, session.base), { signal: AbortSignal.timeout(60_000) });
		const pageUrl = new URL(response.url);
		const body = await response.text();
		if (response.status >= 400) failed.push(`${route} ${response.status}`);
		if (!response.headers.get('content-type')?.includes('text/html')) continue;
		for (const [, href] of body.matchAll(/<a\b[^>]*?\shref="([^"#]+)/g)) {
			const url = new URL(decodeHref(href), pageUrl);
			if (url.origin !== pageUrl.origin || seen.has(url.pathname)) continue;
			seen.add(url.pathname);
			queue.push(url.pathname);
		}
	}
	return { elapsed: performance.now() - start, routes: seen.size, failed };
}

async function waitForStylesheet(session, marker, start) {
	const deadline = start + 60_000;
	while (performance.now() < deadline) {
		const { text } = await fetchText(`${session.base}${app.route}`).catch(() => ({ text: '' }));
		const hrefs = [...text.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/g)].map((match) => match[1]);
		for (const href of hrefs) {
			const css = await fetchText(new URL(href, session.base).href).catch(() => ({ text: '' }));
			if (css.text.includes(marker)) return performance.now() - start;
		}
		await new Promise((resolve) => setTimeout(resolve, 20));
	}
	throw new Error('stylesheet edit never served');
}

/**
 * Saves an export into a config-imported file and waits for the restarted process to answer.
 *
 * @remarks
 * The old process keeps answering until it stops, so a 200 counts only after the restart was logged and the
 * port went down once.
 */
async function waitForRestart(session, start) {
	const offset = session.output.getOutput().length;
	const url = `${session.base}${app.route}`;
	const deadline = start + 120_000;
	let wentDown = false;
	while (performance.now() < deadline) {
		const restarted = session.output.getOutput().slice(offset).includes('Restarting the development server');
		try {
			const { status } = await fetchText(url);
			if (restarted && wentDown && status === 200) return performance.now() - start;
		} catch {
			if (restarted) wentDown = true;
		}
		await new Promise((resolve) => setTimeout(resolve, 20));
	}
	throw new Error(`restart never completed\n${session.output.getOutput().slice(-4000)}`);
}

async function measureRestartEdit(session) {
	const start = performance.now();
	editFile(app.restartFile, (source) => `${source}\nexport const ecoBenchRestart = ${Date.now()};\n`);
	const elapsed = await waitForRestart(session, start);
	restoreAll();
	await waitForRestart(session, performance.now());
	return elapsed;
}

async function measureDevSession(results) {
	const session = await startDev();
	try {
		results.cold.push(session.cold);
		if (metrics.includes('warm')) {
			for (let i = 0; i < 5; i += 1) await fetchText(`${session.base}${app.route}`);
			const samples = [];
			for (let i = 0; i < 20; i += 1) {
				const start = performance.now();
				const { status } = await fetchText(`${session.base}${app.route}`);
				if (status !== 200) throw new Error(`warm request answered ${status}`);
				samples.push(performance.now() - start);
			}
			results.warm.push(median(samples));
		}
		if (metrics.includes('visit-all')) {
			const visit = await visitAllRoutes(session);
			results['visit-all'].push(visit.elapsed);
			visitedRoutes.push(visit.routes);
			if (visit.failed.length > 0) {
				process.stderr.write(
					`[bench] visit-all: ${visit.failed.length} routes failed: ${visit.failed.join(', ')}\n`,
				);
			}
		}
		for (const [metric, edit] of [
			['server-edit', app.serverEdit],
			['shared-edit', app.sharedEdit],
		]) {
			if (!metrics.includes(metric) || !edit) continue;
			results[metric].push(await measureVisibleEdit(session, edit));
		}
		if (metrics.includes('refresh-edit') && app.refreshEdit) {
			results['refresh-edit'].push(await measureVisibleEdit(session, app.refreshEdit, PAGE_REFETCH_HEADERS));
		}
		if (metrics.includes('browser-edit')) {
			const marker = `eco-bench-${Date.now()}`;
			const rule = `.${marker}{color:red}`;
			const start = performance.now();
			editFile(app.stylesheet, (source) => `${source}\n${rule}\n`);
			results['browser-edit'].push(await waitForStylesheet(session, marker, start));
			restoreAll();
		}
		if (metrics.includes('restart-edit') && app.restartFile) {
			results['restart-edit'].push(await measureRestartEdit(session));
		}
	} finally {
		await stopChildProcess(session.child, 10_000);
		restoreAll();
	}
}

async function measureStartCold(results) {
	const port = await freePort();
	const start = performance.now();
	const proc = spawnCli(['start', '--port', String(port), '--hostname', '127.0.0.1'], {
		ECOPAGES_BASE_URL: `http://127.0.0.1:${port}`,
	});
	try {
		results['start-cold'].push(
			await pollUntil(`http://127.0.0.1:${port}${app.route}`, (r) => r.status === 200, start, proc),
		);
	} finally {
		await stopChildProcess(proc.child, 10_000);
	}
}

async function measureBuild(results) {
	const start = performance.now();
	const proc = spawnCli(['build']);
	const { code } = await waitForProcessExit(proc.child);
	if (code !== 0) throw new Error(`build exited ${code}\n${proc.output.getOutput().slice(-4000)}`);
	results.build.push(performance.now() - start);
}

const visitedRoutes = [];
const results = {
	cold: [],
	warm: [],
	'visit-all': [],
	'server-edit': [],
	'refresh-edit': [],
	'shared-edit': [],
	'browser-edit': [],
	'restart-edit': [],
	build: [],
	'start-cold': [],
};
const devMetrics = metrics.filter((metric) => metric !== 'build' && metric !== 'start-cold');
for (let run = 0; run < runs; run += 1) {
	if (devMetrics.length > 0) await measureDevSession(results);
	if (metrics.includes('build') || (metrics.includes('start-cold') && run === 0)) await measureBuild(results);
	if (metrics.includes('start-cold')) await measureStartCold(results);
	process.stderr.write(`[bench] ${values.app} ${values.runtime} run ${run + 1}/${runs} done\n`);
}

const summary = Object.fromEntries(
	Object.entries(results)
		.filter(([, samples]) => samples.length > 0)
		.map(([metric, samples]) => [
			metric,
			{
				medianMs: Math.round(median(samples)),
				iqrMs: Math.round(quantile(samples, 0.75) - quantile(samples, 0.25)),
				samplesMs: samples.map((sample) => Math.round(sample)),
			},
		]),
);
const report = {
	app: values.app,
	runtime: values.runtime,
	runs,
	...(visitedRoutes.length > 0 ? { visitedRoutes } : {}),
	summary,
};
console.log(JSON.stringify(report, null, '\t'));
if (values.json) writeFileSync(values.json, `${JSON.stringify(report, null, '\t')}\n`);
