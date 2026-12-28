import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { BuildSuccess } from '../build/build-adapter.ts';
import {
	BROWSER_RUNTIME_MODULES,
	DEVELOPMENT_ONLY_BROWSER_RUNTIME_MODULES,
	findTopLevelSideEffects,
	hasTopLevelState,
	isSourceFile,
	PRODUCTION_BROWSER_RUNTIME_MODULES,
	REPO_ROOT,
} from '../build/browser-runtime-modules.test-support.ts';
import { assertBuildSucceeded } from '../build/build-log.ts';
import { RolldownBuildAdapter } from '../build/rolldown/rolldown-build-adapter.ts';
import { isPathInside } from '../utils/path-containment.ts';
import { escapeRegExp } from '../utils/regex-escaping.ts';

const workspaceRouter = path.join(REPO_ROOT, 'packages/browser-router');

const workspaceCore = path.join(REPO_ROOT, 'packages/core');

let root: string;
let result: BuildSuccess;

function writeScript(file: string, source: string): string {
	const name = path.join(root, file);
	writeFileSync(name, source);
	return name;
}

beforeAll(async () => {
	root = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-browser-runtime-chunks-'))));
	const scope = path.join(root, 'node_modules/@ecopages');
	mkdirSync(scope, { recursive: true });
	symlinkSync(workspaceCore, path.join(scope, 'core'), 'junction');
	symlinkSync(workspaceRouter, path.join(scope, 'browser-router'), 'junction');
	const layout = writeScript(
		'base-layout.script.ts',
		`
		import { createRouter } from '@ecopages/browser-router/client';
		createRouter();
	`,
	);
	const navigation = writeScript(
		'navigation.script.ts',
		`
		import { applyPartial, getEcoNavigationRuntime, getRegisteredRerunScript } from '@ecopages/core/client';
		import { getHmrUpdateBatch, isHmrConnected, registerHmrHandler, subscribeToBuildErrors } from '@ecopages/core/dev-client';
		console.log(
			getEcoNavigationRuntime(),
			getRegisteredRerunScript('fixture'),
			applyPartial,
			isHmrConnected(),
			subscribeToBuildErrors(() => undefined),
			registerHmrHandler('/fixture.js', () => undefined),
			getHmrUpdateBatch,
		);
	`,
	);
	const lazy = writeScript(
		'lazy.script.ts',
		`
		import { applyPartial, getRegisteredRerunScript } from '@ecopages/core/client';
		console.log(getRegisteredRerunScript('lazy'), applyPartial);
	`,
	);

	const react = path.join(REPO_ROOT, 'packages/integrations/react');
	const reactRouter = path.join(REPO_ROOT, 'packages/react-router');
	symlinkSync(react, path.join(scope, 'react'), 'junction');
	symlinkSync(reactRouter, path.join(scope, 'react-router'), 'junction');
	symlinkSync(path.join(reactRouter, 'node_modules/react'), path.join(root, 'node_modules/react'), 'junction');
	const page = writeScript(
		'page.tsx',
		`import { createElement } from 'react';
		import { eco } from '@ecopages/core';
		export default eco.page({ render: () => createElement('main', null, 'React Page') });`,
	);
	const island = writeScript(
		'island.tsx',
		`import { createElement } from 'react';
		import { eco } from '@ecopages/core';
		export const Island = eco.component({ render: () => createElement('button', null, 'React Island') });`,
	);

	const build = await new RolldownBuildAdapter().build({
		environment: 'browser',
		root,
		entrypoints: {
			'base-layout': layout,
			navigation,
			lazy,
			'global-injector-bootstrap': path.join(workspaceCore, 'src/client/global-injector-bootstrap.ts'),
			page,
			island,
			'react-boundaries': writeScript(
				'react-boundaries.script.ts',
				`export { createLazyCollectionComponents } from '@ecopages/react/lazy-collection-components';
				export { foreignBoundaryReference } from '@ecopages/react/foreign-boundary';`,
			),
			'react-page-bootstrap': path.join(react, 'src/hydration/browser/page-bootstrap.ts'),
			'react-island-bootstrap': path.join(react, 'src/hydration/browser/island-bootstrap.ts'),
			'react-router-bootstrap': path.join(reactRouter, 'src/page-bootstrap.ts'),
		},
		outdir: path.join(root, 'dist'),
		format: 'esm',
		naming: '[name]-[hash].[ext]',
		splitting: true,
		minify: true,
		sourcemap: 'none',
		writeToDisk: false,
		packageChunks: { minSize: 10 * 1024 },
	});
	assertBuildSucceeded(build, 'The fixture app failed to build');
	result = build;
});

afterAll(() => {
	rmSync(root, { recursive: true, force: true });
});

test.each(PRODUCTION_BROWSER_RUNTIME_MODULES)(
	'a Browser Runtime module is in one non-entry chunk (%s)',
	(runtimeModule) => {
		const chunks = Object.values(result.outputGraph);
		expect(chunks.filter((chunk) => chunk.facadeModuleId === runtimeModule && chunk.isEntry)).toEqual([]);
		const containingChunks = chunks.filter((chunk) => chunk.modules.includes(runtimeModule));
		expect(containingChunks).toEqual([expect.objectContaining({ isEntry: false })]);
	},
);

test('the core modules are in their own Ecopages package chunk', () => {
	const coreChunks = Object.values(result.outputGraph).filter(
		(chunk) => !chunk.isEntry && chunk.modules.some((file) => isPathInside(file, workspaceCore)),
	);
	expect(coreChunks.map((chunk) => path.basename(chunk.fileName))).toEqual([
		expect.stringMatching(/^vendor-ecopages-core-.+\.js$/u),
	]);
});

test('the Layout-only browser-router package stays in a non-entry vendor chunk', () => {
	const chunks = Object.values(result.outputGraph);
	const routerChunks = chunks.filter((chunk) => chunk.modules.some((file) => isPathInside(file, workspaceRouter)));
	expect(routerChunks.map((chunk) => path.basename(chunk.fileName))).toEqual([
		expect.stringMatching(/^vendor-ecopages-browser-router-.+\.js$/u),
	]);
	expect(routerChunks.map((chunk) => chunk.isEntry)).toEqual([false]);
	const importingEntries = chunks.filter(
		(chunk) => chunk.isEntry && routerChunks.some((routerChunk) => chunk.imports.includes(routerChunk.fileName)),
	);
	expect(importingEntries.map((chunk) => chunk.facadeModuleId)).toEqual([path.join(root, 'base-layout.script.ts')]);
});

test('a production build drops React hydration timing', async () => {
	const hydration = path.join(REPO_ROOT, 'packages/integrations/react/src/hydration/browser/page-hydration.ts');
	const entry = writeScript(
		'hydration.script.ts',
		`export { startPageHydration } from ${JSON.stringify(hydration)};`,
	);
	const build = await new RolldownBuildAdapter().build({
		environment: 'browser',
		root,
		entrypoints: { hydration: entry },
		outdir: path.join(root, 'dist'),
		format: 'esm',
		define: { 'process.env.NODE_ENV': '"production"' },
		writeToDisk: false,
	});
	assertBuildSucceeded(build, 'The React hydration fixture failed to build');
	const output = build.outputs.find(({ path: file }) => file.endsWith('.js'));
	expect(output?.content).toContain('startPageHydration');
	expect(output?.content).not.toContain('performance.now()');
	expect(output?.content).not.toContain('reportHydrationDuration');
});

test('a production build of the React bootstraps holds no module that only development uses', async () => {
	const browser = path.join(REPO_ROOT, 'packages/integrations/react/src/hydration/browser');
	const build = await new RolldownBuildAdapter().build({
		environment: 'browser',
		root,
		entrypoints: {
			page: path.join(browser, 'page-bootstrap.ts'),
			island: path.join(browser, 'island-bootstrap.ts'),
			'react-router': path.join(REPO_ROOT, 'packages/react-router/src/page-bootstrap.ts'),
		},
		outdir: path.join(root, 'dist'),
		format: 'esm',
		splitting: true,
		define: { 'process.env.NODE_ENV': '"production"' },
		writeToDisk: false,
	});
	assertBuildSucceeded(build, 'The React bootstraps failed to build');
	const modules = Object.values(build.outputGraph).flatMap((chunk) => chunk.modules);

	expect(modules).toContain(path.join(browser, 'island-hydration.ts'));
	expect(
		modules.filter(
			(file) =>
				/\/hmr\/|-hmr(?:-setup)?\.ts$/u.test(file) || DEVELOPMENT_ONLY_BROWSER_RUNTIME_MODULES.includes(file),
		),
	).toEqual([]);
});

test('Ecopages runtime chunks hold only imports, exports and declarations with pure initializers at the top level', () => {
	const vendorOutputs = result.outputs.filter(
		({ path: file }) => file.endsWith('.js') && path.basename(file).startsWith('vendor-ecopages-'),
	);
	expect(vendorOutputs.length).toBeGreaterThan(0);
	for (const output of vendorOutputs) {
		expect(typeof output.content).toBe('string');
		expect(findTopLevelSideEffects(output.path, String(output.content)), output.path).toEqual([]);
	}
});

test.each([
	['a call in a declaration', "import { initGlobalInjector } from 'x';\nconst injector = initGlobalInjector();"],
	['a top-level listener', "document.addEventListener('eco:after-swap', () => {});"],
	['a listener in a declaration', "const registered = window.addEventListener('x', () => {});"],
	['a member read in a declaration', 'const hook = window.hook;'],
	['a static block', 'class Registry { static { globalThis.x = 1; } }'],
	['a class with a static call', 'class Registry { static value = register(); }'],
	['a new of another class', 'const element = new Element();'],
	['a class with a called superclass', 'class Runtime extends mixin(Base) {}'],
	['a class with a computed key that calls', 'class Runtime { [register()]() {} }'],
	['a class with a computed static key that reads', 'class Runtime { static [window.key] = 1; }'],
	['an annotated call that is not the interop', 'const value = /* @__PURE__ */ register(document.title);'],
	['an annotated interop with extra arguments', 'const value = /* @__PURE__ */ e(a(), 1, window);'],
	['an annotated interop of a member call', 'const value = /* @__PURE__ */ e(a.b(), 1);'],
	[
		'a call of an import from an Ecopages chunk',
		"import { t } from './vendor-ecopages-core-Ab3_-xYz.js';\nconst value = t();",
	],
	[
		'a call of an import from the chunk of another package',
		"import { t } from './vendor-react-tooltip-Ab3_-xYz.js';\nconst value = t();",
	],
	[
		"a call with an argument into a chunk of React's packages",
		"import { t } from './vendor-react-dom-Ab3_-xYz.js';\nconst value = t(1);",
	],
])('the side-effect check rejects %s', (_name, source) => {
	expect(findTopLevelSideEffects('fixture.js', source)).not.toEqual([]);
});

test.each([
	'const state = new Map();\nlet active;\nlet count = 0;',
	'const registry = new WeakMap();\nexport function register() { return registry; }',
	'export class Runtime { static kind = "runtime"; value = 1; }',
	'const handlers = { a: () => 1, b: [] };',
	'class Runtime extends Base { [key]() {} }',
	'const value = /* @__PURE__ */ e(a(), 1);',
	'const value = /* @__PURE__ */ e(a());',
	"import { t } from './vendor-react-dom-Ab3_-xYz.js';\nconst value = t();",
])('the side-effect check accepts a runtime module top level (%s)', (source) => {
	expect(findTopLevelSideEffects('fixture.js', source)).toEqual([]);
});

test('the scan of browser sources finds the modules that hold state', () => {
	const found = BROWSER_RUNTIME_MODULES.map((file) => path.relative(REPO_ROOT, file));
	expect(found).toEqual(
		expect.arrayContaining([
			'packages/browser-router/src/client/active-router.ts',
			'packages/core/src/client/active-page-module.ts',
			'packages/core/src/client/global-injector-runtime.ts',
			'packages/core/src/client/navigation-scripts/registry.ts',
			'packages/core/src/hmr/client/build-error-registry.ts',
			'packages/core/src/hmr/client/hmr-handler-registry.ts',
			'packages/core/src/hmr/client/hmr-session.ts',
			'packages/core/src/hmr/client/hmr-update-batch.ts',
			'packages/core/src/router/client/navigation-coordinator.ts',
			'packages/integrations/react/src/content/lazy-collection-runtime.ts',
			'packages/integrations/react/src/hmr/refresh/refresh-session.ts',
			'packages/integrations/react/src/hydration/browser/foreign-boundary-runtime.ts',
			'packages/integrations/react/src/hydration/browser/hydration-clock.ts',
			'packages/integrations/react/src/hydration/browser/island-runtime.ts',
			'packages/integrations/react/src/hydration/browser/page-runtime.ts',
		]),
	);
});

test('every module that holds state in the built browser graph is a known Browser Runtime module', () => {
	const stateful = Object.values(result.outputGraph)
		.flatMap((chunk) => chunk.modules)
		.filter((file) => isPathInside(file, REPO_ROOT) && !file.includes('/node_modules/') && isSourceFile(file))
		.filter((file) => hasTopLevelState(file, readFileSync(file, 'utf8')));
	const unknown = [...new Set(stateful)].filter((file) => !BROWSER_RUNTIME_MODULES.includes(file));
	expect(unknown.map((file) => path.relative(REPO_ROOT, file))).toEqual([]);
});

test.each([
	'let count = 0;',
	'export let active;',
	'const handlers = new Map();',
	'export const listeners = new Set();',
	'const queue = [];',
	'const cache = {};',
	'const controller = new AbortController();',
	'const VOID = new Set(["br", "hr"]);',
	'const lookup = new Map([["a", 1]]);',
])('the state scan flags %s', (source) => {
	expect(hasTopLevelState('fixture.ts', source)).toBe(true);
});

test.each([
	'const pattern = new RegExp("a+");',
	'const limit = 3;',
	'export function run() { let local = 0; return local; }',
])('the state scan ignores %s', (source) => {
	expect(hasTopLevelState('fixture.ts', source)).toBe(false);
});

function exportTargets(exports: unknown): string[] {
	if (typeof exports === 'string') return [exports];
	if (exports && typeof exports === 'object') return Object.values(exports).flatMap(exportTargets);
	return [];
}

function resolvesToFile(target: string, file: string): boolean {
	if (!target.includes('*')) return target === file;
	const glob = escapeRegExp(target).replace('\\*', '(?<subpath>.+)').replaceAll('\\*', '\\k<subpath>');
	return new RegExp(`^${glob}$`, 'u').test(file);
}

test('no package export names a Browser Runtime module', () => {
	const violations: string[] = [];
	for (const group of ['packages', 'packages/integrations']) {
		const packagesDir = path.join(REPO_ROOT, group);
		for (const entry of readdirSync(packagesDir, { withFileTypes: true })) {
			if (!entry.isDirectory()) continue;
			const packageDir = path.join(packagesDir, entry.name);
			const manifestPath = path.join(packageDir, 'package.json');
			if (!existsSync(manifestPath)) continue;
			const manifest: { private?: boolean; exports?: unknown } = JSON.parse(readFileSync(manifestPath, 'utf8'));
			if (manifest.private) continue;
			for (const target of exportTargets(manifest.exports)) {
				const resolved = path.resolve(packageDir, target);
				if (BROWSER_RUNTIME_MODULES.some((file) => resolvesToFile(resolved, file))) {
					violations.push(`${manifestPath}: ${target}`);
				}
			}
		}
	}
	expect(violations).toEqual([]);
});
