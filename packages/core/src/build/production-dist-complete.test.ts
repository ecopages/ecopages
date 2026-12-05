import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it } from 'vitest';
import { fileSystem } from '@ecopages/file-system';
import { assertProductionDistComplete } from './production-dist-complete.ts';
import { PRODUCTION_ASSET_LEDGER_FILENAME } from './production-asset-ledger.ts';
import { PRODUCTION_ROUTES_FILENAME } from './production-route-list.ts';
import { SERVER_MODULES_MANIFEST_FILENAME } from './server/server-modules-manifest.ts';
import { SERVER_BUNDLE_DIR, SERVER_BUNDLE_FILENAME } from '../utils/resolve-entry-file.ts';

describe('assertProductionDistComplete', () => {
	const tempDirs: string[] = [];

	afterEach(() => {
		for (const tempDir of tempDirs.splice(0)) {
			fileSystem.remove(tempDir);
		}
	});

	function writeJson(filePath: string, payload: unknown): void {
		fileSystem.ensureDir(path.dirname(filePath));
		writeFileSync(filePath, `${JSON.stringify(payload)}\n`);
	}

	function createCompleteDist(buildId = 'build-1') {
		const rootDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-dist-complete-')));
		tempDirs.push(rootDir);
		const serverDir = path.join(rootDir, 'dist', SERVER_BUNDLE_DIR);
		fileSystem.ensureDir(serverDir);
		writeFileSync(path.join(serverDir, SERVER_BUNDLE_FILENAME), 'export {};\n');
		writeFileSync(path.join(serverDir, 'page.mjs'), 'export {};\n');
		writeJson(path.join(serverDir, 'manifest.json'), {
			serverEntry: SERVER_BUNDLE_FILENAME,
			buildId,
		});
		writeJson(path.join(serverDir, PRODUCTION_ROUTES_FILENAME), {
			buildId,
			routes: [],
		});
		writeJson(path.join(serverDir, SERVER_MODULES_MANIFEST_FILENAME), {
			buildId,
			modules: { 'src/pages/index.tsx': 'page.mjs' },
		});
		writeJson(path.join(serverDir, PRODUCTION_ASSET_LEDGER_FILENAME), {
			buildId,
			entries: [],
			browserOutputs: [],
		});
		return rootDir;
	}

	it('accepts a dist/ whose manifests share one build id and whose listed files exist', () => {
		const rootDir = createCompleteDist();
		expect(() => assertProductionDistComplete(rootDir, 'dist')).not.toThrow();
	});

	it('rejects manifests that disagree on the build id', () => {
		const rootDir = createCompleteDist('build-a');
		writeFileSync(
			path.join(rootDir, 'dist', SERVER_BUNDLE_DIR, PRODUCTION_ROUTES_FILENAME),
			`${JSON.stringify({ buildId: 'build-b', routes: [] })}\n`,
		);
		expect(() => assertProductionDistComplete(rootDir, 'dist')).toThrow(/disagree on the build id/);
	});

	it('rejects a listed server module that is missing', () => {
		const rootDir = createCompleteDist();
		fileSystem.remove(path.join(rootDir, 'dist', SERVER_BUNDLE_DIR, 'page.mjs'));
		expect(() => assertProductionDistComplete(rootDir, 'dist')).toThrow(
			/The production server module .*page\.mjs is missing/,
		);
	});

	it('preserves the parse error when reporting a corrupt server-modules map', () => {
		const rootDir = createCompleteDist();
		writeFileSync(
			path.join(rootDir, 'dist', SERVER_BUNDLE_DIR, SERVER_MODULES_MANIFEST_FILENAME),
			'{ invalid json',
		);
		let failure: unknown;
		try {
			assertProductionDistComplete(rootDir, 'dist');
		} catch (error) {
			failure = error;
		}
		expect(failure).toBeInstanceOf(Error);
		expect((failure as Error).message).toMatch(/The production server-modules map .* is invalid or unreadable/);
		expect((failure as Error).cause).toBeInstanceOf(SyntaxError);
	});

	it.each([
		['no routes array', { buildId: 'build-1' }],
		[
			'a route without a file',
			{ buildId: 'build-1', routes: [{ pathname: '/', kind: 'exact', role: 'page', paramNames: [] }] },
		],
	])('rejects a route list with %s, so a sealed start never scans for routes', (_case, payload) => {
		const rootDir = createCompleteDist();
		writeJson(path.join(rootDir, 'dist', SERVER_BUNDLE_DIR, PRODUCTION_ROUTES_FILENAME), payload);

		expect(() => assertProductionDistComplete(rootDir, 'dist')).toThrow(
			/The production route list .*routes\.json is invalid or unreadable\. Run `ecopages build` again\./,
		);
	});

	it('rejects a dist/ whose asset ledger is missing instead of starting unsealed', () => {
		const rootDir = createCompleteDist();
		fileSystem.remove(path.join(rootDir, 'dist', SERVER_BUNDLE_DIR, PRODUCTION_ASSET_LEDGER_FILENAME));

		expect(() => assertProductionDistComplete(rootDir, 'dist')).toThrow(
			/The production asset ledger .*processed-assets\.json is missing\. Run `ecopages build` again\./,
		);
	});

	it('rejects an unreadable asset ledger instead of starting without it', () => {
		const rootDir = createCompleteDist();
		writeFileSync(path.join(rootDir, 'dist', SERVER_BUNDLE_DIR, 'processed-assets.json'), '{ bad');

		expect(() => assertProductionDistComplete(rootDir, 'dist')).toThrow(
			/The production asset ledger .* is invalid or unreadable/,
		);
	});
});
