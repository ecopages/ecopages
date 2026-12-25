import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, it } from 'vitest';
import { Processor } from '../../plugins/processor.ts';
import { copyFixtureApp } from '../../../__fixtures__/app/copy-fixture-app.ts';
import { createFixtureAppConfig } from '../../../__fixtures__/app/test-app-config.ts';
import { collectServerModuleEntries, isRolldownServerModuleEntry } from './server-module-entries.ts';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';

class ExtraEntryProcessor extends Processor {
	private readonly extraEntries: string[];

	constructor(extraEntries: string[]) {
		super({ name: 'extra-entry-processor' });
		this.extraEntries = extraEntries;
	}

	override async setup(): Promise<void> {}

	override listProductionServerModuleEntries(): string[] {
		return this.extraEntries;
	}
}

describe('collectServerModuleEntries', () => {
	const roots: string[] = [];

	afterEach(() => {
		for (const root of roots.splice(0)) {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it('includes the production server module entries of Processors and Integrations that exist on disk', async () => {
		const rootDir = path.fromNative(mkdtempSync(path.join(os.tmpdir(), 'server-module-entries-')));
		roots.push(rootDir);
		const existing = path.join(rootDir, 'posts.ts');
		const fromIntegration = path.join(rootDir, 'functions.ts');
		const missing = path.join(rootDir, 'missing.ts');
		writeFileSync(existing, 'export const entries = [];\n');
		writeFileSync(fromIntegration, 'export const functions = [];\n');
		mkdirSync(path.join(rootDir, 'src'), { recursive: true });

		const entries = collectServerModuleEntries({
			appConfig: {
				rootDir,
				templatesExt: ['.tsx'],
				absolutePaths: {},
				processors: new Map([['extra', new ExtraEntryProcessor([existing, missing])]]),
				integrations: [{ listProductionServerModuleEntries: () => [fromIntegration, missing] }],
			} as unknown as EcoPagesAppConfig,
			router: { templateRoutes: [] },
		});

		assert.deepEqual(entries, [path.resolve(existing), path.resolve(fromIntegration)]);
	});

	it('does not add a Layout a Page passes as eco.page({ layout }) as an entry', () => {
		const rootDir = path.fromNative(mkdtempSync(path.join(os.tmpdir(), 'server-module-layout-refs-')));
		roots.push(rootDir);
		mkdirSync(path.join(rootDir, 'src/pages'), { recursive: true });
		mkdirSync(path.join(rootDir, 'src/shells'), { recursive: true });
		const page = path.join(rootDir, 'src/pages/index.tsx');
		writeFileSync(
			page,
			"import { Outer } from '../shells/outer.tsx';\nexport default eco.page({ layout: Outer, render: () => null });\n",
		);
		writeFileSync(path.join(rootDir, 'src/shells/outer.tsx'), 'export const Outer = () => null;\n');

		const entries = collectServerModuleEntries({
			appConfig: {
				rootDir,
				absolutePaths: {},
				processors: new Map(),
				integrations: [],
			} as unknown as EcoPagesAppConfig,
			router: { templateRoutes: [{ filePath: page }] },
		});

		assert.deepEqual(entries, [path.resolve(page)]);
	});
});

describe('isRolldownServerModuleEntry', () => {
	let appDir: string | undefined;

	afterEach(() => {
		if (appDir) rmSync(appDir, { recursive: true, force: true });
		appDir = undefined;
	});

	it('leaves out Pages of any Integration that compiles its own modules', async () => {
		appDir = copyFixtureApp();
		const appConfig = await createFixtureAppConfig({ rootDir: appDir });
		const pagesDir = appConfig.absolutePaths.pagesDir;
		const withTemplates = {
			...appConfig,
			integrations: [
				...appConfig.integrations,
				{ name: 'templates', extensions: ['.tpl'], compilePageModule: () => ({ default: () => '' }) },
			],
		} as unknown as typeof appConfig;

		assert.equal(appConfig.templatesExt.includes('.html'), true);
		assert.equal(isRolldownServerModuleEntry(path.join(pagesDir, 'about.html'), appConfig), false);
		assert.equal(isRolldownServerModuleEntry(path.join(pagesDir, 'about.tpl'), withTemplates), false);
		assert.equal(isRolldownServerModuleEntry(path.join(pagesDir, 'index.ts'), withTemplates), true);
	});
});
