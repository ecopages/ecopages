import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { path } from '@ecopages/file-system/path';
import { tmpdir } from 'node:os';
import { afterEach, describe, it, vi } from 'vitest';
import { fileSystem } from '@ecopages/file-system';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import { SERVE_CONFIG_FILENAME } from '../deployment/serve-config.ts';
import { ProductionBundle } from '../deployment/production-bundle.ts';
import {
	getServerBundleOutputPaths,
	resolveProductionDistDir,
	resolveProductionServerEntry,
	writeServerBundleDeployManifest,
} from './server-bundle-deploy-manifest.ts';
import { SERVER_BUNDLE_DIR, SERVER_BUNDLE_FILENAME } from '../utils/resolve-entry-file.ts';

describe('server-bundle-deploy-manifest', () => {
	const tempDirs: string[] = [];

	afterEach(() => {
		vi.restoreAllMocks();
		for (const tempDir of tempDirs.splice(0)) {
			fileSystem.remove(tempDir);
		}
	});

	it('writes deploy manifest and resolves production entry from manifest', () => {
		const rootDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-server-entry-cache-')));
		tempDirs.push(rootDir);
		const distDir = path.join(rootDir, 'dist');
		const workDir = path.join(rootDir, '.eco');
		fileSystem.ensureDir(distDir);
		fileSystem.ensureDir(workDir);

		const appConfig = {
			rootDir,
			distDir: 'dist',
			absolutePaths: {
				distDir,
				workDir,
			},
			processors: new Map(),
			integrations: [],
		} as unknown as EcoPagesAppConfig;

		const serverEntryPath = path.join(distDir, SERVER_BUNDLE_DIR, SERVER_BUNDLE_FILENAME);
		fileSystem.ensureDir(path.dirname(serverEntryPath));
		writeFileSync(serverEntryPath, 'export {};\n', 'utf8');

		writeServerBundleDeployManifest(appConfig, serverEntryPath);

		const { manifestPath } = getServerBundleOutputPaths(appConfig);
		assert.equal(fileSystem.exists(manifestPath), true);

		const resolved = resolveProductionServerEntry(rootDir, 'dist');
		assert.equal(resolved, serverEntryPath);
	});

	function createBuiltApp(prefix: string, distDirName = 'dist') {
		const rootDir = path.fromNative(mkdtempSync(path.join(tmpdir(), prefix)));
		tempDirs.push(rootDir);
		const distDir = path.join(rootDir, distDirName);
		const serverOutdir = path.join(distDir, SERVER_BUNDLE_DIR);
		fileSystem.ensureDir(serverOutdir);
		const serveConfigPath = path.join(serverOutdir, SERVE_CONFIG_FILENAME);
		const serverEntryPath = path.join(serverOutdir, SERVER_BUNDLE_FILENAME);
		writeFileSync(serveConfigPath, 'export default () => ({});\n', 'utf8');
		writeFileSync(serverEntryPath, 'export {};\n', 'utf8');
		const appConfig = { rootDir, distDir: distDirName, absolutePaths: { distDir } } as unknown as EcoPagesAppConfig;
		writeServerBundleDeployManifest(appConfig, serverEntryPath);
		return { rootDir, appConfig, serverOutdir, serveConfigPath };
	}

	it('records no absolute path', () => {
		const { appConfig } = createBuiltApp('eco-deploy-manifest-paths-');
		const manifest = JSON.parse(readFileSync(getServerBundleOutputPaths(appConfig).manifestPath, 'utf8')) as Record<
			string,
			string
		>;

		assert.deepEqual(manifest, {
			serverEntry: SERVER_BUNDLE_FILENAME,
			serveConfig: SERVE_CONFIG_FILENAME,
			buildId: manifest.buildId,
		});
		assert.equal(typeof manifest.buildId, 'string');
		assert.ok(manifest.buildId.length > 0);
		assert.deepEqual(
			Object.values(manifest).filter((value) => path.isAbsolute(value) || value.includes(appConfig.rootDir)),
			[],
		);
	});

	it('resolves the server entry and the serve config after the bundle moves to another directory', () => {
		const built = createBuiltApp('eco-deploy-manifest-moved-');
		const deployDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-deploy-manifest-target-')));
		tempDirs.push(deployDir);
		cpSync(path.join(built.rootDir, 'dist'), path.join(deployDir, 'dist'), { recursive: true });
		rmSync(built.rootDir, { recursive: true, force: true });

		const movedServerDir = path.join(deployDir, 'dist', SERVER_BUNDLE_DIR);
		assert.equal(
			resolveProductionServerEntry(deployDir, 'dist'),
			path.join(movedServerDir, SERVER_BUNDLE_FILENAME),
		);
		assert.equal(
			new ProductionBundle('dist', deployDir).serveConfig(),
			path.join(movedServerDir, SERVE_CONFIG_FILENAME),
		);
	});

	it('looks for the server bundle in the given distDir', () => {
		const { rootDir, serverOutdir, serveConfigPath } = createBuiltApp('eco-deploy-manifest-dist-dir-', 'build');

		assert.equal(resolveProductionServerEntry(rootDir, 'build'), path.join(serverOutdir, SERVER_BUNDLE_FILENAME));
		assert.equal(resolveProductionServerEntry(rootDir, 'dist'), undefined);
		assert.equal(new ProductionBundle('build', rootDir).serveConfig(), serveConfigPath);
	});

	it('treats a server entry without a manifest as no bundle and finds no serve config in it', () => {
		const rootDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-deploy-manifest-missing-')));
		tempDirs.push(rootDir);
		const serverDir = path.join(rootDir, 'dist', SERVER_BUNDLE_DIR);
		fileSystem.ensureDir(serverDir);
		writeFileSync(path.join(serverDir, SERVER_BUNDLE_FILENAME), 'export {};\n', 'utf8');

		assert.equal(resolveProductionServerEntry(rootDir, 'dist'), undefined);
		assert.throws(
			() => new ProductionBundle('dist', rootDir).serveConfig(),
			/No readable production bundle manifest/,
		);
	});

	it('asks for a new build when the manifest names no serve config', () => {
		const { rootDir, appConfig } = createBuiltApp('eco-deploy-manifest-older-');
		const { manifestPath } = getServerBundleOutputPaths(appConfig);
		const { serveConfig: _serveConfig, ...older } = JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<
			string,
			string
		>;
		writeFileSync(manifestPath, JSON.stringify(older), 'utf8');

		assert.throws(
			() => new ProductionBundle('dist', rootDir).serveConfig(),
			/names no serve config.*ecopages build/,
		);
	});

	it('resolves nothing when no server bundle was built', () => {
		const rootDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-deploy-manifest-none-')));
		tempDirs.push(rootDir);

		assert.equal(resolveProductionServerEntry(rootDir, 'dist'), undefined);
	});

	describe('resolveProductionDistDir', () => {
		it('selects the only build output below the project root, whatever its name', async () => {
			const { rootDir } = createBuiltApp('eco-deploy-manifest-select-', 'build');

			assert.equal(await resolveProductionDistDir({ cwd: rootDir }), path.join(rootDir, 'build'));
		});

		it('refuses to choose between build outputs and names each of them', async () => {
			const { rootDir } = createBuiltApp('eco-deploy-manifest-ambiguous-', 'dist');
			cpSync(path.join(rootDir, 'dist'), path.join(rootDir, 'build'), { recursive: true });

			await assert.rejects(
				resolveProductionDistDir({ cwd: rootDir }),
				/Multiple production bundles found: build, dist\. Pass --dist-dir <dir> to select one\./,
			);
		});

		it('ignores a project folder whose server/manifest.json is not a production bundle', async () => {
			const { rootDir } = createBuiltApp('eco-deploy-manifest-unrelated-', 'dist');
			mkdirSync(path.join(rootDir, 'src', 'server'), { recursive: true });
			writeFileSync(path.join(rootDir, 'src', 'server', 'manifest.json'), '{ "name": "app" }\n', 'utf8');

			assert.equal(await resolveProductionDistDir({ cwd: rootDir }), path.join(rootDir, 'dist'));
		});

		it('finds a dot-prefixed build output', async () => {
			const { rootDir } = createBuiltApp('eco-deploy-manifest-dot-', '.output');

			assert.equal(await resolveProductionDistDir({ cwd: rootDir }), path.join(rootDir, '.output'));
		});

		it('tells how to select an output that discovery cannot see', async () => {
			const { rootDir } = createBuiltApp('eco-deploy-manifest-nested-', 'out/web');

			await assert.rejects(resolveProductionDistDir({ cwd: rootDir }), /or pass --dist-dir <dir>/);
			assert.equal(
				await resolveProductionDistDir({ cwd: rootDir, distDir: 'out/web' }),
				path.join(rootDir, 'out', 'web'),
			);
		});

		it('selects the named output among several', async () => {
			const { rootDir } = createBuiltApp('eco-deploy-manifest-named-', 'dist');
			cpSync(path.join(rootDir, 'dist'), path.join(rootDir, 'build'), { recursive: true });

			assert.equal(
				await resolveProductionDistDir({ cwd: rootDir, distDir: 'build' }),
				path.join(rootDir, 'build'),
			);
		});

		it('fails instead of using another output when the named one holds no bundle', async () => {
			const { rootDir } = createBuiltApp('eco-deploy-manifest-named-missing-', 'dist');

			await assert.rejects(
				resolveProductionDistDir({ cwd: rootDir, distDir: 'build' }),
				/No production bundle found in build\/server/,
			);
		});

		it('explains a static-only build instead of asking for another build', async () => {
			const rootDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-deploy-manifest-static-')));
			tempDirs.push(rootDir);
			fileSystem.ensureDir(path.join(rootDir, 'dist', 'client'));
			writeFileSync(path.join(rootDir, 'dist', 'client', 'index.html'), '<html></html>');

			await assert.rejects(resolveProductionDistDir({ cwd: rootDir }), /static-only build.*ecopages preview/);
			await assert.rejects(
				resolveProductionDistDir({ cwd: rootDir, distDir: 'dist' }),
				/dist\/ holds a static-only build.*ecopages preview/,
			);
		});

		it('asks for a build when there is no output, and ignores a directory without a manifest', async () => {
			const rootDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-deploy-manifest-empty-')));
			tempDirs.push(rootDir);
			fileSystem.ensureDir(path.join(rootDir, 'dist', SERVER_BUNDLE_DIR));
			writeFileSync(path.join(rootDir, 'dist', SERVER_BUNDLE_DIR, SERVER_BUNDLE_FILENAME), 'export {};\n');

			await assert.rejects(resolveProductionDistDir({ cwd: rootDir }), /Run `ecopages build`/);
		});
	});
});
