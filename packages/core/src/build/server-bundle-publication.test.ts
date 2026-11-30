import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { path } from '@ecopages/file-system/path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fileSystem } from '@ecopages/file-system';
import { createServerBundleStagingDirectory, publishServerBundle } from './server-bundle-publication.ts';

describe('server bundle publication', () => {
	const tempDirs: string[] = [];

	afterEach(() => {
		for (const tempDir of tempDirs.splice(0)) rmSync(tempDir, { recursive: true, force: true });
	});

	function createFixture(): { rootDir: string; serverOutdir: string } {
		const rootDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-server-publication-')));
		tempDirs.push(rootDir);
		const serverOutdir = path.join(rootDir, 'dist', 'server');
		fileSystem.ensureDir(serverOutdir);
		return { rootDir, serverOutdir };
	}

	it('publishes the bundle beside the existing server modules', () => {
		const { serverOutdir } = createFixture();
		const pagePath = path.join(serverOutdir, 'page.mjs');
		fileSystem.write(pagePath, 'export const page = true;');
		fileSystem.write(path.join(serverOutdir, 'server-modules.json'), '{"page":"page.mjs"}');

		const stagingDir = createServerBundleStagingDirectory(serverOutdir);
		fileSystem.write(path.join(stagingDir, 'manifest.json'), '{"serverEntry":"app.mjs"}');
		writeFileSync(path.join(stagingDir, 'app.mjs'), 'new app');
		writeFileSync(path.join(stagingDir, 'eco.config.mjs'), 'new config');

		publishServerBundle(stagingDir, serverOutdir);

		expect(readFileSync(path.join(serverOutdir, 'app.mjs'), 'utf8')).toBe('new app');
		expect(readFileSync(path.join(serverOutdir, 'eco.config.mjs'), 'utf8')).toBe('new config');
		expect(fileSystem.readFileSync(pagePath)).toBe('export const page = true;');
		expect(fileSystem.readFileSync(path.join(serverOutdir, 'server-modules.json'))).toBe('{"page":"page.mjs"}');
	});

	it('rejects a bundle that would overwrite a file already emitted into the server directory', () => {
		const { serverOutdir } = createFixture();
		fileSystem.write(path.join(serverOutdir, 'eco.config.mjs'), 'declared server file');
		const stagingDir = createServerBundleStagingDirectory(serverOutdir);
		fileSystem.write(path.join(stagingDir, 'manifest.json'), '{"serverEntry":"app.mjs"}');
		fileSystem.write(path.join(stagingDir, 'eco.config.mjs'), 'new config');
		writeFileSync(path.join(stagingDir, 'app.mjs'), 'new app');

		expect(() => publishServerBundle(stagingDir, serverOutdir)).toThrow('eco.config.mjs');
		expect(fileSystem.readFileSync(path.join(serverOutdir, 'eco.config.mjs'))).toBe('declared server file');
		expect(fileSystem.exists(path.join(serverOutdir, 'manifest.json'))).toBe(false);
		expect(fileSystem.exists(path.join(serverOutdir, 'app.mjs'))).toBe(false);
	});

	it('publishes the loader and deploy manifest after the files the loader needs', () => {
		const { serverOutdir } = createFixture();
		const stagingDir = createServerBundleStagingDirectory(serverOutdir);
		fileSystem.write(path.join(stagingDir, 'app.mjs'), 'new app');
		fileSystem.write(path.join(stagingDir, 'app.bundle.mjs'), 'new bundle');
		fileSystem.write(path.join(stagingDir, 'eco.config.mjs'), 'new config');
		fileSystem.write(path.join(stagingDir, 'manifest.json'), '{"serverEntry":"app.mjs"}');

		const rename = fileSystem.rename;
		vi.spyOn(fileSystem, 'rename').mockImplementation((source, destination) => {
			if (path.basename(destination) === 'app.mjs') {
				expect(fileSystem.exists(path.join(serverOutdir, 'app.bundle.mjs'))).toBe(true);
				expect(fileSystem.exists(path.join(serverOutdir, 'eco.config.mjs'))).toBe(true);
			}
			if (path.basename(destination) === 'manifest.json') {
				expect(fileSystem.exists(path.join(serverOutdir, 'app.mjs'))).toBe(true);
			}
			rename(source, destination);
		});
		publishServerBundle(stagingDir, serverOutdir);
	});

	it('keeps existing server files when the staging directory is missing', () => {
		const { rootDir, serverOutdir } = createFixture();
		writeFileSync(path.join(serverOutdir, 'app.mjs'), 'old app');

		expect(() => publishServerBundle(path.join(rootDir, 'missing-staging'), serverOutdir)).toThrow();

		expect(readFileSync(path.join(serverOutdir, 'app.mjs'), 'utf8')).toBe('old app');
	});
});
