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
import { parseSync } from 'oxc-parser';
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { BuildSuccess } from '../build/build-adapter.ts';
import { BROWSER_RUNTIME_MODULES, REPO_ROOT } from '../build/browser-runtime-modules.test-support.ts';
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
		import {
			getEcoNavigationRuntime,
			getRegisteredRerunScript,
			isHmrConnected,
			subscribeToBuildErrors,
		} from '@ecopages/core/client';
		console.log(
			getEcoNavigationRuntime(),
			getRegisteredRerunScript('fixture'),
			isHmrConnected(),
			subscribeToBuildErrors(() => undefined),
		);
	`,
	);
	const lazy = writeScript(
		'lazy.script.ts',
		`
		import { getRegisteredRerunScript } from '@ecopages/core/client';
		console.log(getRegisteredRerunScript('lazy'));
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

test.each(BROWSER_RUNTIME_MODULES)('a Browser Runtime module is in one non-entry chunk (%s)', (runtimeModule) => {
	const chunks = Object.values(result.outputGraph);
	expect(chunks.filter((chunk) => chunk.facadeModuleId === runtimeModule && chunk.isEntry)).toEqual([]);
	const containingChunks = chunks.filter((chunk) => chunk.modules.includes(runtimeModule));
	expect(containingChunks).toEqual([expect.objectContaining({ isEntry: false })]);
});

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

test('Ecopages runtime chunks use only imports, exports and declarations at the top level', () => {
	const vendorOutputs = result.outputs.filter(
		({ path: file }) => file.endsWith('.js') && path.basename(file).startsWith('vendor-ecopages-'),
	);
	expect(vendorOutputs.length).toBeGreaterThan(0);
	for (const output of vendorOutputs) {
		expect(typeof output.content).toBe('string');
		const { errors, program } = parseSync(output.path, String(output.content), { sourceType: 'module' });
		expect(errors.map((error) => error.message)).toEqual([]);
		expect(
			program.body
				.filter((statement) => !statement.type.endsWith('Declaration'))
				.map(({ start, end }) => String(output.content).slice(start, end)),
			output.path,
		).toEqual([]);
	}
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
