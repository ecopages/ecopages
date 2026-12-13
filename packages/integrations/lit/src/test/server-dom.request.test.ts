import { cpSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadEcoPagesConfig } from '../../../../core/src/config/load-eco-config.ts';
import { createNodeApp } from '../../../../core/src/adapters/node/create-app.ts';
import { createDevHost } from '../../../../core/src/dev.ts';
import { attachDevServerGraph } from '../../../../core/src/build/server/dev-server-graph.test-helpers.ts';
import type { EcopagesApp } from '@ecopages/core/create-app';
import {
	clearSsrScriptEvaluations,
	countSsrScriptEvaluations,
} from './fixtures/mixed-server-dom-app/src/components/ssr-script-evaluations.ts';

const ORIGIN = 'http://localhost:3000';
const FIXTURE_SOURCE = path.fromFileUrl(new URL('./fixtures/mixed-server-dom-app', import.meta.url));
const WORKSPACE_NODE_MODULES = path.fromFileUrl(
	new URL('../../../../../playground/kitchen-sink/node_modules', import.meta.url),
);

const appDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-mixed-server-dom-')));
cpSync(FIXTURE_SOURCE, appDir, { recursive: true });
symlinkSync(WORKSPACE_NODE_MODULES, path.join(appDir, 'node_modules'), 'dir');

let app: EcopagesApp;

async function requestPage(pathname: string): Promise<{ status: number; html: string }> {
	const response = await app.fetch(new Request(`${ORIGIN}${pathname}/`));
	return { status: response.status, html: await response.text() };
}

beforeEach(() => {
	vi.stubEnv('ECOPAGES_EVALUATION_LOG_DIR', appDir);
});

beforeAll(async () => {
	vi.stubEnv('ECOPAGES_EVALUATION_LOG_DIR', appDir);
	clearSsrScriptEvaluations();
	const appConfig = await loadEcoPagesConfig({ configFile: path.join(appDir, 'eco.config.ts') });
	await attachDevServerGraph(appConfig);
	app = await createNodeApp({
		appConfig,
		serverOptions: { hostname: '127.0.0.1', port: 0 },
		cliArgs: { preview: false, build: false, start: false, dev: false, serveOnly: false, keepGoing: false },
		host: createDevHost(),
	});
}, 60_000);

afterAll(async () => {
	try {
		await app?.stop();
	} finally {
		vi.stubEnv('ECOPAGES_EVALUATION_LOG_DIR', appDir);
		clearSsrScriptEvaluations();
		rmSync(appDir, { recursive: true, force: true });
		vi.unstubAllEnvs();
	}
});

describe('server DOM across Lit and Radiant', () => {
	it('A Lit component keeps rendering after a Radiant element', async () => {
		const first = await requestPage('/kita-with-lit');
		expect(first.status).toBe(200);
		expect(first.html).toContain('Kita with Lit');
		expect(first.html).toContain('server-dom-lit-probe');
		expect(first.html).toContain('<template shadowrootmode="open">');
		expect(first.html).toContain('data-server-dom-lit-probe');

		const radiantPage = await requestPage('/jsx-with-radiant');
		expect(radiantPage.status).toBe(200);
		expect(radiantPage.html).toContain('data-server-dom-radiant-probe');

		const third = await requestPage('/kita-with-lit');
		expect(third.status).toBe(200);
		expect(third.html).toContain('<template shadowrootmode="open">');
		expect(third.html).toContain('data-server-dom-lit-probe');
	}, 60_000);

	it('renders a Lit Page with a Radiant child and a JSX Page with a Lit child in either request order, repeated and concurrently', async () => {
		const assertLitWithRadiant = (html: string) => {
			expect(html).toContain('data-server-dom-radiant-probe');
		};
		const assertJsxWithLit = (html: string) => {
			expect(html).toContain('<template shadowrootmode="open">');
			expect(html).toContain('data-server-dom-lit-probe');
		};

		const litFirst = await requestPage('/lit-with-radiant');
		expect(litFirst.status).toBe(200);
		assertLitWithRadiant(litFirst.html);

		const jsxSecond = await requestPage('/jsx-with-lit');
		expect(jsxSecond.status).toBe(200);
		assertJsxWithLit(jsxSecond.html);

		const jsxAgain = await requestPage('/jsx-with-lit');
		expect(jsxAgain.status).toBe(200);
		assertJsxWithLit(jsxAgain.html);

		const litAgain = await requestPage('/lit-with-radiant');
		expect(litAgain.status).toBe(200);
		assertLitWithRadiant(litAgain.html);

		const concurrent = await Promise.all([
			requestPage('/lit-with-radiant'),
			requestPage('/jsx-with-lit'),
			requestPage('/kita-with-lit'),
			requestPage('/jsx-with-radiant'),
			requestPage('/lit-with-locals'),
		]);

		for (const response of concurrent) {
			expect(response.status).toBe(200);
		}
		assertLitWithRadiant(concurrent[0].html);
		assertJsxWithLit(concurrent[1].html);
		expect(concurrent[2].html).toContain('data-server-dom-lit-probe');
		expect(concurrent[2].html).toContain('<template shadowrootmode="open">');
		expect(concurrent[3].html).toContain('data-server-dom-radiant-probe');
		expect(concurrent[4].html).toContain('data-viewer');
		expect(concurrent[4].html).toContain('ada');
		expect(concurrent[4].html).toContain('data-server-dom-lit-probe');
		expect(concurrent[4].html).toContain('<template shadowrootmode="open">');
	}, 60_000);
});

/** Lists the script tags of a document in order, each by its `data-eco-script-id`, else its `src`. */
function listScripts(html: string): string[] {
	return Array.from(html.matchAll(/<script\b[^>]*>/g), ([tag]) => {
		const id = /data-eco-script-id="([^"]+)"/.exec(tag)?.[1];
		return id ?? /\ssrc="([^"]+)"/.exec(tag)?.[1] ?? 'inline';
	});
}

describe('ssr script ownership', () => {
	it('A Radiant script on a Lit Page is evaluated once', async () => {
		const page = await requestPage('/lit-with-ssr-once-radiant');

		expect(page.status).toBe(200);
		expect(countSsrScriptEvaluations('ssr-once-radiant-probe')).toBe(1);
		expect(page.html).toMatch(
			/<ssr-once-radiant-probe\b[^>]*\sdata-radiant-ssr\b[^>]*>[^]*?data-ssr-once-radiant-probe/,
		);
	}, 60_000);

	it('A Lit element declared on a Kita Component is still server-rendered', async () => {
		const page = await requestPage('/lit-with-kita-lit-element');

		expect(page.status).toBe(200);
		expect(countSsrScriptEvaluations('ssr-once-lit-probe')).toBe(1);
		expect(page.html).toMatch(
			/<ssr-once-lit-probe\b[^>]*><template shadowrootmode="open">[^]*?data-ssr-once-lit-probe/,
		);
	}, 60_000);

	it('A Lit element declared on a Kita Component on a Kita Page is server-rendered', async () => {
		const page = await requestPage('/kita-with-kita-lit-element');

		expect(page.status).toBe(200);
		expect(page.html).toMatch(
			/<ssr-once-lit-probe\b[^>]*><template shadowrootmode="open">[^]*?data-ssr-once-lit-probe/,
		);
		expect(page.html.match(/<template shadowrootmode="open">/g)).toHaveLength(1);
	}, 60_000);

	it('A Lit element written as a raw tag in a React Component is server-rendered', async () => {
		const page = await requestPage('/react-with-raw-lit');

		expect(page.status).toBe(200);
		expect(page.html).toMatch(
			/<ssr-once-lit-probe\b[^>]*><template shadowrootmode="open">[^]*?data-ssr-once-lit-probe/,
		);
		expect(page.html.match(/<template shadowrootmode="open">/g)).toHaveLength(1);
	}, 60_000);

	it('Lit hydration support precedes the Lit element script on a Kita Page', async () => {
		const page = await requestPage('/kita-with-kita-lit-element');
		const scripts = listScripts(page.html);
		const elementIndex = scripts.findIndex((script) => script.includes('ssr-once-lit-probe'));

		expect(elementIndex).toBeGreaterThan(-1);
		expect(scripts.indexOf('lit-hydrate-support')).toBeGreaterThan(-1);
		expect(scripts.indexOf('lit-hydrate-support')).toBeLessThan(elementIndex);
	}, 60_000);

	it('Global scripts keep one order whichever Integration owns the Page', async () => {
		const globalScripts = ['lit-hydrate-support', 'ecopages-jsx-radiant-hydrator'];
		const componentScripts = ['server-dom-lit-probe.script', 'server-dom-radiant-probe.script'];

		for (const pathname of ['/lit-with-both', '/kita-with-both']) {
			const page = await requestPage(pathname);
			expect(page.status).toBe(200);

			const scripts = listScripts(page.html);
			const componentIndexes = componentScripts.map((name) =>
				scripts.findIndex((script) => script.includes(name)),
			);
			expect(scripts.filter((script) => globalScripts.includes(script))).toEqual(globalScripts);
			expect(componentIndexes).not.toContain(-1);
			expect(Math.max(...globalScripts.map((id) => scripts.indexOf(id)))).toBeLessThan(
				Math.min(...componentIndexes),
			);
		}
	}, 60_000);
});
