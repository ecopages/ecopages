import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import jscodeshift from 'jscodeshift';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import transform from './migrate-core-entrypoints.ts';

const j = jscodeshift.withParser('tsx');

function runTransform(source: string, filePath = 'fixture.tsx'): string | null {
	return transform({ path: filePath, source }, { j, jscodeshift: j, stats: () => {}, report: () => {} }, {});
}

/** An app outside the repository, with the given files of the published `@ecopages/core` installed. */
function createApp(coreFiles: Record<string, string>): string {
	const root = mkdtempSync(path.join(tmpdir(), 'eco-codemod-core-'));
	onTestFinished(() => rmSync(root, { recursive: true, force: true }));
	for (const [name, content] of Object.entries(coreFiles)) {
		const file = path.join(root, 'node_modules/@ecopages/core', name);
		mkdirSync(path.dirname(file), { recursive: true });
		writeFileSync(file, content);
	}
	return path.join(root, 'src/plugins/fixture.ts');
}

describe('migrate-core-entrypoints', () => {
	it('checks the imports of an app against the declarations of the core it has installed', () => {
		const file = createApp({
			'src/client.d.ts': 'export {};\n',
			'src/integration.d.ts': [
				"export { IntegrationPlugin, type IntegrationPluginConfig } from './plugins/integration-plugin.js';",
				"export * from './plugins/define-integration.js';",
			].join('\n'),
			'src/plugins/define-integration.d.ts':
				'export declare function defineIntegration(): void;\nexport type IntegrationDefinition = object;\n',
			'src/plugins/define-integration.js': 'export function defineIntegration() {}\n',
			'src/plugins/integration-plugin.d.ts': 'export declare class IntegrationPlugin {}\n',
		});
		const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

		expect(
			runTransform(
				[
					"import { IntegrationPlugin, type IntegrationPluginConfig } from '@ecopages/core/plugins/integration-plugin';",
					"import type { IntegrationDefinition } from '@ecopages/core/plugins/define-integration';",
					"import { HmrStrategy } from '@ecopages/core/hmr/hmr-strategy';",
				].join('\n'),
				file,
			),
		).toBe(
			[
				"import { IntegrationPlugin, type IntegrationPluginConfig } from '@ecopages/core/integration';",
				"import type { IntegrationDefinition } from '@ecopages/core/integration';",
				"import { HmrStrategy } from '@ecopages/core/hmr/hmr-strategy';",
			].join('\n'),
		);
		expect(warning).toHaveBeenCalledTimes(1);
		expect(warning).toHaveBeenCalledWith(expect.stringContaining("'HmrStrategy' is not exported"));
	});

	it('leaves imports unchanged and asks for the new core when the installed one has no role entries', () => {
		const file = createApp({ 'src/index.d.ts': 'export {};\n' });
		const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

		expect(
			runTransform("import { IntegrationPlugin } from '@ecopages/core/plugins/integration-plugin';", file),
		).toBeNull();
		expect(warning).toHaveBeenCalledWith(expect.stringContaining('install the version you upgrade to first'));
	});

	it('maps deep Integration imports and re-exports to their role entry', () => {
		const source = [
			"import { createIntegrationRenderer, type IntegrationRenderer } from '@ecopages/core/route-renderer/orchestration/integration-renderer';",
			"export { StringMarkupRenderer } from '@ecopages/core/route-renderer/orchestration/string-markup-renderer';",
		].join('\n');

		expect(runTransform(source)).toBe(
			[
				"import { createIntegrationRenderer, type IntegrationRenderer } from '@ecopages/core/integration';",
				"export { StringMarkupRenderer } from '@ecopages/core/integration';",
			].join('\n'),
		);
	});

	it('keeps the line ending of the source on every line it rewrites', () => {
		const source = [
			"import { createIntegrationRenderer } from '@ecopages/core/route-renderer/orchestration/integration-renderer';",
			'export const renderer = createIntegrationRenderer;',
			'',
		].join('\r\n');

		expect(runTransform(source)).toBe(
			[
				"import { createIntegrationRenderer } from '@ecopages/core/integration';",
				'export const renderer = createIntegrationRenderer;',
				'',
			].join('\r\n'),
		);
	});

	it('maps the browser layout normalizer to the Client entry', () => {
		expect(
			runTransform("import { ensurePageConfigLayouts } from '@ecopages/core/eco/page-layout-normalization';"),
		).toBe("import { ensurePageConfigLayouts } from '@ecopages/core/client';");
	});

	it('inspects directory-style role entries', () => {
		expect(runTransform("import { finalizeEcoPagesConfig } from '@ecopages/core/internal/finalize-config';")).toBe(
			"import { finalizeEcoPagesConfig } from '@ecopages/core/config';",
		);
	});

	it('maps known client and Integration helpers only when the role entry exports them', () => {
		const source = [
			"import { defineDevTool } from '@ecopages/core/dev-toolbar/define-dev-tool';",
			"import { resolveLayoutEntryProps } from '@ecopages/core/route-renderer/orchestration/document-shell/layout-shell-props.service';",
		].join('\n');
		const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

		expect(runTransform(source)).toBe(
			[
				"import { defineDevTool } from '@ecopages/core/dev-client';",
				"import { resolveLayoutEntryProps } from '@ecopages/core/integration';",
			].join('\n'),
		);
		expect(warning).not.toHaveBeenCalled();
		warning.mockRestore();
	});

	it('leaves imports unchanged and reports names missing from a role entry', () => {
		const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

		expect(
			runTransform(
				"import { HASHED_BROWSER_ASSET_INDEX_FILENAME } from '@ecopages/core/assets/hashed-browser-asset';",
			),
		).toBeNull();
		expect(warning).toHaveBeenCalledWith(
			expect.stringContaining("'HASHED_BROWSER_ASSET_INDEX_FILENAME' is not exported"),
		);
		warning.mockRestore();
	});

	it('warns on dynamic imports and require calls but rewrites resolution calls', () => {
		const source = [
			"const scroll = await import('@ecopages/core/client/scroll');",
			"const scripts = require('@ecopages/core/client/navigation-scripts');",
			"const contract = import.meta.resolve('@ecopages/core/dev-toolbar/dev-toolbar-manifest-contract');",
			"const tool = require.resolve('@ecopages/core/dev-toolbar/define-dev-tool');",
		].join('\n');
		const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

		expect(runTransform(source)).toBe(
			[
				"const scroll = await import('@ecopages/core/client/scroll');",
				"const scripts = require('@ecopages/core/client/navigation-scripts');",
				"const contract = import.meta.resolve('@ecopages/core/dev-client');",
				"const tool = require.resolve('@ecopages/core/dev-client');",
			].join('\n'),
		);
		expect(warning).toHaveBeenCalledWith(expect.stringContaining('dynamic module access cannot be verified'));
		expect(warning).toHaveBeenCalledTimes(2);
		warning.mockRestore();
	});

	it('leaves retained entries and unknown package paths unchanged', () => {
		const source = [
			"const runtime = import.meta.resolve('@ecopages/core/hmr/client/hmr-runtime');",
			"const writer = import.meta.resolve('@ecopages/core/config/write-types');",
			"import { eco } from '@ecopages/core';",
		].join('\n');

		expect(runTransform(source)).toBeNull();
	});

	it('reports an import of a removed subpath and leaves it unchanged, so it is not pointed at an entry without its symbols', () => {
		const source = [
			"import { BUILD_ERROR_EVENT } from '@ecopages/core/dev-toolbar/build-error-contract';",
			"const contract = import.meta.resolve('@ecopages/core/dev-toolbar/build-error-contract');",
		].join('\n');
		const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

		expect(runTransform(source)).toBeNull();
		expect(warning).toHaveBeenCalledTimes(2);
		expect(warning).toHaveBeenCalledWith(expect.stringContaining('subscribeToBuildErrors'));
		warning.mockRestore();
	});

	it('drops the argument of getEcoNavigationRuntime, whatever the import is named, and leaves other calls alone', () => {
		const source = [
			"import { getEcoNavigationRuntime, getEcoNavigationRuntime as navigation } from '@ecopages/core/client';",
			'const current = getEcoNavigationRuntime(window);',
			'const other = navigation(document.defaultView);',
			'const unrelated = getEcoNavigationRuntime();',
		].join('\n');

		expect(runTransform(source)).toBe(
			[
				"import { getEcoNavigationRuntime, getEcoNavigationRuntime as navigation } from '@ecopages/core/client';",
				'const current = getEcoNavigationRuntime();',
				'const other = navigation();',
				'const unrelated = getEcoNavigationRuntime();',
			].join('\n'),
		);
		expect(
			runTransform(
				'function getEcoNavigationRuntime(w) { return w; }\nconst x = getEcoNavigationRuntime(window);',
			),
		).toBeNull();
	});
});
