import { mkdtempSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it } from 'vitest';
import { createRecordingFileSystem, fileSystem, installFileSystem, nodeFs } from '@ecopages/file-system';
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
		writeFileSync(path.join(serverDir, 'eco.serve.mjs'), 'export default () => ({});\n');
		writeJson(path.join(serverDir, 'manifest.json'), {
			serverEntry: SERVER_BUNDLE_FILENAME,
			serveConfig: 'eco.serve.mjs',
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

	it('rejects a dist/ whose serve config is missing, naming it', () => {
		const rootDir = createCompleteDist();
		fileSystem.remove(path.join(rootDir, 'dist', SERVER_BUNDLE_DIR, 'eco.serve.mjs'));
		expect(() => assertProductionDistComplete(rootDir, 'dist')).toThrow(
			/serve config .*eco\.serve\.mjs is missing/,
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

	/** Runs the check through a file system that records every path it touches, and returns those paths. */
	function touchedByCheck(rootDir: string, distDir = 'dist'): { touched: string[]; failure: unknown } {
		const recording = createRecordingFileSystem(nodeFs);
		const restore = installFileSystem(recording);
		let failure: unknown;
		try {
			assertProductionDistComplete(rootDir, distDir);
		} catch (error) {
			failure = error;
		} finally {
			restore();
		}
		return { touched: recording.recordedPaths.map((file) => path.resolve(file)), failure };
	}

	it.each([
		[
			'a server module',
			(rootDir: string, outside: string) =>
				writeJson(path.join(rootDir, 'dist', SERVER_BUNDLE_DIR, SERVER_MODULES_MANIFEST_FILENAME), {
					buildId: 'build-1',
					modules: {
						'src/pages/index.tsx': path.relative(path.join(rootDir, 'dist', SERVER_BUNDLE_DIR), outside),
					},
				}),
		],
		[
			'an asset output',
			(rootDir: string, outside: string) =>
				writeJson(path.join(rootDir, 'dist', SERVER_BUNDLE_DIR, PRODUCTION_ASSET_LEDGER_FILENAME), {
					buildId: 'build-1',
					entries: [],
					browserOutputs: [path.relative(path.join(rootDir, 'dist'), outside)],
				}),
		],
	])('rejects %s listed outside the bundle before it touches any listed file', (_case, list) => {
		const rootDir = createCompleteDist();
		const outside = path.join(rootDir, 'outside.mjs');
		writeFileSync(outside, 'export {};\n');
		list(rootDir, outside);

		const { touched, failure } = touchedByCheck(rootDir);

		expect(String(failure)).toMatch(/lists .*outside\.mjs, which is outside dist\. Run `ecopages build` again\./);
		expect(touched).not.toContain(outside);
		expect(touched).not.toContain(path.join(rootDir, 'dist', SERVER_BUNDLE_DIR, 'page.mjs'));
	});

	it('rejects a listed output that links out of the bundle, without reading what it links to', () => {
		const rootDir = createCompleteDist();
		const outside = path.join(rootDir, 'secret.css');
		writeFileSync(outside, '.secret {}\n');
		fileSystem.ensureDir(path.join(rootDir, 'dist/client'));
		symlinkSync('../../secret.css', path.join(rootDir, 'dist/client/app.css'));
		writeJson(path.join(rootDir, 'dist', SERVER_BUNDLE_DIR, PRODUCTION_ASSET_LEDGER_FILENAME), {
			buildId: 'build-1',
			entries: [],
			browserOutputs: ['client/app.css'],
		});

		const { touched, failure } = touchedByCheck(rootDir);

		expect(String(failure)).toMatch(/dist\/client\/app\.css links outside dist\. Run `ecopages build` again\./);
		expect(touched).not.toContain(outside);
	});

	it('accepts a listed output whose link climbs through another link, as the system resolves it', () => {
		const rootDir = createCompleteDist();
		fileSystem.ensureDir(path.join(rootDir, 'dist/client/deep/inner'));
		writeFileSync(path.join(rootDir, 'dist/client/deep/app.css'), '.app {}\n');
		symlinkSync('deep/inner', path.join(rootDir, 'dist/client/sub'));
		symlinkSync('sub/../app.css', path.join(rootDir, 'dist/client/app.css'));
		writeJson(path.join(rootDir, 'dist', SERVER_BUNDLE_DIR, PRODUCTION_ASSET_LEDGER_FILENAME), {
			buildId: 'build-1',
			entries: [],
			browserOutputs: ['client/app.css'],
		});

		expect(() => assertProductionDistComplete(rootDir, 'dist')).not.toThrow();
	});

	/**
	 * @remarks
	 * Skipped on Windows: Node resolves an absolute link target there before it creates the link, which collapses the
	 * `..`, so the link would point at itself.
	 */
	it.skipIf(process.platform === 'win32')(
		'accepts a listed output whose absolute link climbs through another link, as the system resolves it',
		() => {
			const rootDir = createCompleteDist();
			const client = path.join(rootDir, 'dist/client');
			fileSystem.ensureDir(path.join(client, 'deep/inner'));
			writeFileSync(path.join(client, 'deep/app.css'), '.app {}\n');
			symlinkSync('deep/inner', path.join(client, 'sub'));
			symlinkSync(path.toNative(`${client}/sub/../app.css`), path.join(client, 'app.css'));
			writeJson(path.join(rootDir, 'dist', SERVER_BUNDLE_DIR, PRODUCTION_ASSET_LEDGER_FILENAME), {
				buildId: 'build-1',
				entries: [],
				browserOutputs: ['client/app.css'],
			});

			expect(() => assertProductionDistComplete(rootDir, 'dist')).not.toThrow();
		},
	);

	it('accepts a bundle whose folder is a link to a folder of another name', () => {
		const rootDir = createCompleteDist();
		renameSync(path.join(rootDir, 'dist'), path.join(rootDir, 'release'));
		symlinkSync('release', path.join(rootDir, 'dist'), 'dir');

		expect(touchedByCheck(rootDir).failure).toBeUndefined();
	});

	it('accepts a bundle whose folder is a link to a folder at another depth, reading its outputs from there', () => {
		const rootDir = createCompleteDist();
		fileSystem.ensureDir(path.join(rootDir, 'dist/client'));
		writeFileSync(path.join(rootDir, 'dist/client/app.css'), '.app {}\n');
		writeJson(path.join(rootDir, 'dist', SERVER_BUNDLE_DIR, PRODUCTION_ASSET_LEDGER_FILENAME), {
			buildId: 'build-1',
			entries: [],
			browserOutputs: ['client/app.css'],
		});
		fileSystem.ensureDir(path.join(rootDir, 'releases'));
		renameSync(path.join(rootDir, 'dist'), path.join(rootDir, 'releases/v1'));
		symlinkSync('releases/v1', path.join(rootDir, 'dist'), 'dir');

		expect(touchedByCheck(rootDir).failure).toBeUndefined();
	});

	it('rejects an unreadable asset ledger instead of starting without it', () => {
		const rootDir = createCompleteDist();
		writeFileSync(path.join(rootDir, 'dist', SERVER_BUNDLE_DIR, 'processed-assets.json'), '{ bad');

		expect(() => assertProductionDistComplete(rootDir, 'dist')).toThrow(
			/The production asset ledger .* is invalid or unreadable/,
		);
	});
});
