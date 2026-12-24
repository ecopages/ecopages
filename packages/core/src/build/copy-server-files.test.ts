import { execFileSync } from 'node:child_process';
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it } from 'vitest';
import { fileSystem } from '@ecopages/file-system';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import { copyDeclaredServerFiles } from './copy-server-files.ts';
import { SERVER_BUNDLE_DIR } from '../utils/resolve-entry-file.ts';

describe('copyDeclaredServerFiles', () => {
	const tempDirs: string[] = [];

	afterEach(() => {
		for (const tempDir of tempDirs.splice(0)) {
			fileSystem.remove(tempDir);
		}
	});

	function createApp(serverFiles?: string[]) {
		const rootDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-server-files-')));
		tempDirs.push(rootDir);
		const distDir = path.join(rootDir, 'dist');
		fileSystem.ensureDir(path.join(distDir, SERVER_BUNDLE_DIR));
		return {
			rootDir,
			distDir: 'dist',
			serverFiles,
			absolutePaths: { distDir },
		} as unknown as EcoPagesAppConfig;
	}

	it('copies declared files into dist/server/ by basename', async () => {
		const appConfig = createApp(['data/*.json']);
		mkdirSync(path.join(appConfig.rootDir, 'data'), { recursive: true });
		writeFileSync(path.join(appConfig.rootDir, 'data/messages.json'), '{"ok":true}\n');

		await copyDeclaredServerFiles(appConfig);

		expect(readFileSync(path.join(appConfig.rootDir, 'dist/server/messages.json'), 'utf8')).toBe('{"ok":true}\n');
	});

	it.skipIf(process.platform === 'win32')('names a declared pipe instead of waiting for its content', async () => {
		const appConfig = createApp(['queue.pipe']);
		execFileSync('mkfifo', [path.join(appConfig.rootDir, 'queue.pipe')]);

		await expect(copyDeclaredServerFiles(appConfig)).rejects.toThrow(/"queue\.pipe": it is not a regular file/u);
	});

	it('copies the content a declared link leads to, never the link, which would lead out of dist/', async () => {
		const appConfig = createApp(['latest.json']);
		writeFileSync(path.join(appConfig.rootDir, 'v1.json'), '{"version":1}\n');
		symlinkSync('v1.json', path.join(appConfig.rootDir, 'latest.json'));

		await copyDeclaredServerFiles(appConfig);

		const copy = path.join(appConfig.rootDir, 'dist/server/latest.json');
		expect(lstatSync(copy).isFile()).toBe(true);
		expect(readFileSync(copy, 'utf8')).toBe('{"version":1}\n');
	});

	it('rejects a declared file that would overwrite an existing dist/server/ artifact', async () => {
		const appConfig = createApp(['data/*.mjs']);
		mkdirSync(path.join(appConfig.rootDir, 'data'), { recursive: true });
		writeFileSync(path.join(appConfig.rootDir, 'data/index-B1x2y3.mjs'), 'export const fromApp = true;\n');
		writeFileSync(path.join(appConfig.rootDir, 'dist/server/index-B1x2y3.mjs'), 'export const generated = true;\n');

		await expect(copyDeclaredServerFiles(appConfig)).rejects.toThrow(/would overwrite index-B1x2y3\.mjs/);
	});

	it.each(['manifest.json', 'package.json', 'processed-assets.json', 'eco.serve.mjs', 'PROCESSED-ASSETS.JSON'])(
		'rejects a declared file named %s, which the build writes after copying serverFiles',
		async (name) => {
			const appConfig = createApp(['data/*']);
			mkdirSync(path.join(appConfig.rootDir, 'data'), { recursive: true });
			writeFileSync(path.join(appConfig.rootDir, 'data', name), '{}\n');

			await expect(copyDeclaredServerFiles(appConfig)).rejects.toThrow(
				new RegExp(`${name.replaceAll('.', '\\.')} is a file the build writes`),
			);
		},
	);

	it('rejects two declared files that share a basename', async () => {
		const appConfig = createApp(['a/*.txt', 'b/*.txt']);
		mkdirSync(path.join(appConfig.rootDir, 'a'), { recursive: true });
		mkdirSync(path.join(appConfig.rootDir, 'b'), { recursive: true });
		writeFileSync(path.join(appConfig.rootDir, 'a/note.txt'), 'a\n');
		writeFileSync(path.join(appConfig.rootDir, 'b/note.txt'), 'b\n');

		await expect(copyDeclaredServerFiles(appConfig)).rejects.toThrow(/serverFiles copy collision/);
	});

	it('rejects two declared files whose basenames differ only in case', async () => {
		const appConfig = createApp(['a/*.txt', 'b/*.txt']);
		mkdirSync(path.join(appConfig.rootDir, 'a'), { recursive: true });
		mkdirSync(path.join(appConfig.rootDir, 'b'), { recursive: true });
		writeFileSync(path.join(appConfig.rootDir, 'a/note.txt'), 'a\n');
		writeFileSync(path.join(appConfig.rootDir, 'b/NOTE.txt'), 'b\n');

		await expect(copyDeclaredServerFiles(appConfig)).rejects.toThrow(/serverFiles copy collision/);
	});
});
