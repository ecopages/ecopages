import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '../path.ts';
import { expect, test, vi } from 'vitest';
import { NodeFileSystem } from './node.ts';

/**
 * Longest a test waits for the watcher to report a change.
 *
 * @remarks
 * The platform can deliver a native event seconds late on a busy machine. The deadline is longer than any such
 * delay, so a wait that fails means the event never came. Each test that waits sets a timeout above the sum of its
 * waits.
 */
const EVENT_DEADLINE_MS = 10_000;

function eventually(assertion: () => void): Promise<void> {
	return vi.waitFor(assertion, { timeout: EVENT_DEADLINE_MS, interval: 25 });
}

test('NodeFileSystem.glob uses native Node glob semantics with ignore support', async () => {
	const rootDir = path.fromNative(fs.mkdtempSync(path.join(tmpdir(), 'eco-node-fs-glob-')));
	const fileSystem = new NodeFileSystem();

	fs.mkdirSync(path.join(rootDir, 'nested'), { recursive: true });
	fs.writeFileSync(path.join(rootDir, 'entry.ts'), 'export const entry = true;', 'utf8');
	fs.writeFileSync(path.join(rootDir, 'nested', 'child.ts'), 'export const child = true;', 'utf8');
	fs.writeFileSync(path.join(rootDir, 'nested', 'ignored.ts'), 'export const ignored = true;', 'utf8');

	try {
		const matches = await fileSystem.glob(['**/*.ts', 'nested/*.ts'], {
			cwd: rootDir,
			ignore: ['**/ignored.ts'],
		});

		assert.deepEqual(matches.sort(), ['entry.ts', 'nested/child.ts']);
	} finally {
		fs.rmSync(rootDir, { recursive: true, force: true });
	}
});

test("NodeFileSystem reads and hashes a missing file with Node's error as the cause", async () => {
	const fileSystem = new NodeFileSystem();
	const missing = path.join(path.fromNative(tmpdir()), 'eco-node-fs-missing.txt');
	const failure = {
		message: expect.stringContaining(missing),
		cause: expect.objectContaining({ code: 'ENOENT' }),
	};

	await expect(fileSystem.readFile(missing)).rejects.toMatchObject(failure);
	expect(() => fileSystem.readFileSync(missing)).toThrow(expect.objectContaining(failure));
	expect(() => fileSystem.hash(missing)).toThrow(expect.objectContaining(failure));
});

test('NodeFileSystem.moveDirectory moves a directory to a free path and refuses a taken one', () => {
	const rootDir = path.fromNative(fs.mkdtempSync(path.join(tmpdir(), 'eco-node-fs-move-')));
	const fileSystem = new NodeFileSystem();
	const source = path.join(rootDir, 'source');
	const at = (name: string) => path.join(rootDir, name);
	try {
		fs.mkdirSync(source);
		fs.writeFileSync(path.join(source, 'file.txt'), 'content');
		fs.mkdirSync(at('empty'));
		fs.writeFileSync(at('file'), 'kept');
		fs.symlinkSync(at('nowhere'), at('dangling'), 'junction');

		for (const taken of ['empty', 'file', 'dangling']) {
			expect(() => fileSystem.moveDirectory(source, at(taken))).toThrow(
				expect.objectContaining({ code: 'EEXIST' }),
			);
		}
		expect(fs.readdirSync(at('empty'))).toEqual([]);
		expect(fs.readFileSync(at('file'), 'utf8')).toBe('kept');
		expect(fs.lstatSync(at('dangling')).isSymbolicLink()).toBe(true);

		expect(() => fileSystem.moveDirectory(at('missing'), at('free'))).toThrow(
			expect.objectContaining({ code: 'ENOENT' }),
		);
		expect(fs.existsSync(at('free'))).toBe(false);

		fileSystem.moveDirectory(source, at('free'));
		expect(fs.readFileSync(path.join(at('free'), 'file.txt'), 'utf8')).toBe('content');
		expect(fs.existsSync(source)).toBe(false);
	} finally {
		fs.rmSync(rootDir, { recursive: true, force: true });
	}
});

test('NodeFileSystem.cloneFile writes the content a link leads to as a regular file, never a link', () => {
	const rootDir = path.fromNative(fs.mkdtempSync(path.join(tmpdir(), 'eco-node-fs-clone-')));
	const fileSystem = new NodeFileSystem();
	try {
		fs.writeFileSync(path.join(rootDir, 'target.js'), 'export const target = 1;\n');
		fs.symlinkSync('target.js', path.join(rootDir, 'link.js'));

		fileSystem.cloneFile(path.join(rootDir, 'link.js'), path.join(rootDir, 'copy.js'));

		expect(fs.lstatSync(path.join(rootDir, 'copy.js')).isSymbolicLink()).toBe(false);
		expect(fs.readFileSync(path.join(rootDir, 'copy.js'), 'utf8')).toBe('export const target = 1;\n');
		fs.writeFileSync(path.join(rootDir, 'copy.js'), 'changed');
		expect(fs.readFileSync(path.join(rootDir, 'target.js'), 'utf8')).toBe('export const target = 1;\n');
	} finally {
		fs.rmSync(rootDir, { recursive: true, force: true });
	}
});

test('NodeFileSystem.glob follows directory links when asked, naming files by the path through the link', async () => {
	const rootDir = path.fromNative(fs.mkdtempSync(path.join(tmpdir(), 'eco-node-fs-glob-links-')));
	const fileSystem = new NodeFileSystem();
	fs.mkdirSync(path.join(rootDir, 'pages'), { recursive: true });
	fs.mkdirSync(path.join(rootDir, 'shared/inner'), { recursive: true });
	fs.writeFileSync(path.join(rootDir, 'pages/index.ts'), '');
	fs.writeFileSync(path.join(rootDir, 'shared/page.ts'), '');
	fs.writeFileSync(path.join(rootDir, 'shared/inner/deep.ts'), '');
	fs.writeFileSync(path.join(rootDir, 'shared/inner/skipped.ts'), '');
	fs.symlinkSync('../shared', path.join(rootDir, 'pages/linked'));
	try {
		assert.deepEqual((await fileSystem.glob(['**/*.ts'], { cwd: path.join(rootDir, 'pages') })).sort(), [
			'index.ts',
		]);
		assert.deepEqual(
			(
				await fileSystem.glob(['**/*.ts'], {
					cwd: path.join(rootDir, 'pages'),
					ignore: ['**/skipped.ts'],
					followSymlinks: true,
				})
			).sort(),
			['index.ts', 'linked/inner/deep.ts', 'linked/page.ts'],
		);
	} finally {
		fs.rmSync(rootDir, { recursive: true, force: true });
	}
});

test('NodeFileSystem.glob reports each folder link it follows, an empty one included', async () => {
	const rootDir = path.fromNative(fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(), 'eco-node-fs-glob-followed-'))));
	const fileSystem = new NodeFileSystem();
	fs.mkdirSync(path.join(rootDir, 'pages'), { recursive: true });
	fs.mkdirSync(path.join(rootDir, 'empty'), { recursive: true });
	fs.mkdirSync(path.join(rootDir, 'shared/inner'), { recursive: true });
	fs.symlinkSync('../empty', path.join(rootDir, 'pages/blank'));
	fs.symlinkSync('../shared', path.join(rootDir, 'pages/linked'));
	fs.symlinkSync('../../empty', path.join(rootDir, 'shared/inner/again'));
	const followed: Array<[string, string]> = [];
	try {
		await fileSystem.glob(['**/*.ts'], {
			cwd: path.join(rootDir, 'pages'),
			followSymlinks: (link, real) => followed.push([link, real]),
		});

		expect(followed.sort()).toEqual([
			['blank', path.join(rootDir, 'empty')],
			['linked', path.join(rootDir, 'shared')],
			['linked/inner/again', path.join(rootDir, 'empty')],
		]);
	} finally {
		fs.rmSync(rootDir, { recursive: true, force: true });
	}
});

test.each([
	['a link to a folder it is inside', (rootDir: string) => fs.symlinkSync('..', path.join(rootDir, 'pages/up'))],
	[
		'two folders that link to each other',
		(rootDir: string) => {
			fs.mkdirSync(path.join(rootDir, 'other'));
			fs.symlinkSync('../other', path.join(rootDir, 'pages/to-other'));
			fs.symlinkSync('../pages', path.join(rootDir, 'other/to-pages'));
		},
	],
])('NodeFileSystem.glob fails on %s when it follows links, naming the link', async (_case, link) => {
	const rootDir = path.fromNative(fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(), 'eco-node-fs-glob-loop-'))));
	const fileSystem = new NodeFileSystem();
	fs.mkdirSync(path.join(rootDir, 'pages'));
	fs.writeFileSync(path.join(rootDir, 'pages/index.ts'), '');
	link(rootDir);
	try {
		await expect(
			fileSystem.glob(['**/*.ts'], { cwd: path.join(rootDir, 'pages'), followSymlinks: true }),
		).rejects.toThrow(
			/leads back to .*, a folder the glob is already inside, so following links there would never end\./,
		);
	} finally {
		fs.rmSync(rootDir, { recursive: true, force: true });
	}
});

test('NodeFileSystem.watch reports nested changes without initial events', async () => {
	const testRoot = path.fromNative(fs.mkdtempSync(path.join(tmpdir(), 'eco-node-fs-watch-parent-')));
	const rootDir = path.fromNative(fs.realpathSync(fs.mkdtempSync(path.join(testRoot, 'root-'))));
	const fileSystem = new NodeFileSystem();
	const sourceDir = path.join(rootDir, 'src');
	const nestedDir = path.join(sourceDir, 'nested');
	const ignoredDir = path.join(rootDir, 'node_modules', 'dep');
	fs.mkdirSync(sourceDir, { recursive: true });
	fs.mkdirSync(ignoredDir, { recursive: true });
	const existingFile = path.join(sourceDir, 'existing.ts');
	fs.writeFileSync(existingFile, 'export const existing = 1;', 'utf8');
	const changes: Array<{ type: string; path: string }> = [];
	const ignoredPaths: string[] = [];
	const watcher = fileSystem.watch([rootDir], {
		onChange: (change) => changes.push(change),
		onError: (error) => {
			throw error;
		},
		ignored: (watchedPath) => {
			const ignored = watchedPath.split('/').includes('node_modules');
			if (ignored) ignoredPaths.push(watchedPath);
			return ignored;
		},
	});

	try {
		await watcher.ready;
		expect(changes).toEqual([]);
		fs.writeFileSync(existingFile, 'export const existing = 2;', 'utf8');
		await eventually(() => expect(changes).toContainEqual({ type: 'change', path: existingFile }));
		await new Promise((resolve) => setTimeout(resolve, 100));
		expect(changes).toEqual([{ type: 'change', path: existingFile }]);

		changes.length = 0;
		fs.mkdirSync(nestedDir);
		const createdFile = path.join(nestedDir, 'created.ts');
		fs.writeFileSync(createdFile, 'export const created = 1;', 'utf8');
		await eventually(() =>
			expect(changes).toEqual(
				expect.arrayContaining([
					{ type: 'addDir', path: nestedDir },
					{ type: 'add', path: createdFile },
				]),
			),
		);
		await new Promise((resolve) => setTimeout(resolve, 100));
		expect(changes).toEqual([
			{ type: 'addDir', path: nestedDir },
			{ type: 'add', path: createdFile },
		]);

		changes.length = 0;
		const replacement = path.join(sourceDir, 'existing.tmp.ts');
		fs.writeFileSync(replacement, 'export const existing = 3;', 'utf8');
		fs.renameSync(replacement, existingFile);
		await eventually(() => expect(changes).toContainEqual({ type: 'change', path: existingFile }));
		await new Promise((resolve) => setTimeout(resolve, 100));
		expect(changes).toEqual([{ type: 'change', path: existingFile }]);

		changes.length = 0;
		fs.rmSync(existingFile);
		await eventually(() => expect(changes).toContainEqual({ type: 'unlink', path: existingFile }));

		changes.length = 0;
		fs.rmSync(nestedDir, { recursive: true });
		await eventually(() => expect(changes).toContainEqual({ type: 'unlinkDir', path: nestedDir }));
		changes.length = 0;
		fs.writeFileSync(path.join(ignoredDir, 'index.js'), 'module.exports = true;', 'utf8');
		await new Promise((resolve) => setTimeout(resolve, 100));
		expect(changes).toEqual([]);
		assert.ok(ignoredPaths.includes(path.join(rootDir, 'node_modules')));
		assert.ok(
			!ignoredPaths.some((ignoredPath) => ignoredPath.startsWith(path.join(rootDir, 'node_modules', 'dep'))),
		);
	} finally {
		await watcher.close();
		fs.rmSync(testRoot, { recursive: true, force: true });
	}
}, 60_000);

test('NodeFileSystem.watch maps real paths back to a symlinked root and follows a root created later', async () => {
	const realRoot = path.fromNative(fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(), 'eco-node-fs-watch-real-'))));
	const requestedRoot = path.join(tmpdir(), `eco-node-fs-watch-link-${Date.now()}`);
	const futureParent = path.join(path.dirname(realRoot), `eco-node-fs-watch-future-${Date.now()}`);
	const futureRoot = path.join(futureParent, 'created-later');
	const fileSystem = new NodeFileSystem();
	fs.symlinkSync(realRoot, requestedRoot, 'dir');
	const changes: Array<{ type: string; path: string }> = [];
	const watcher = fileSystem.watch([requestedRoot, futureRoot], {
		onChange: (change) => changes.push(change),
		onError: (error) => {
			throw error;
		},
	});

	try {
		await watcher.ready;
		const newDirectory = path.join(realRoot, 'nested');
		fs.mkdirSync(newDirectory);
		await eventually(() =>
			expect(changes).toContainEqual({ type: 'addDir', path: path.join(requestedRoot, 'nested') }),
		);
		const newFile = path.join(newDirectory, 'linked.ts');
		fs.writeFileSync(newFile, 'export {};', 'utf8');
		await eventually(() =>
			expect(changes).toContainEqual({ type: 'add', path: path.join(requestedRoot, 'nested', 'linked.ts') }),
		);
		changes.length = 0;
		fs.mkdirSync(futureRoot, { recursive: true });
		const futureFile = path.join(futureRoot, 'future.ts');
		fs.writeFileSync(futureFile, 'export {};', 'utf8');
		await eventually(() => expect(changes).toContainEqual({ type: 'add', path: futureFile }));
		await new Promise((resolve) => setTimeout(resolve, 100));
		expect(changes).toEqual([
			{ type: 'addDir', path: futureRoot },
			{ type: 'add', path: futureFile },
		]);
	} finally {
		await watcher.close();
		fs.rmSync(requestedRoot, { force: true });
		fs.rmSync(futureParent, { recursive: true, force: true });
		fs.rmSync(realRoot, { recursive: true, force: true });
	}
}, 40_000);

test('NodeFileSystem.watch observes an existing file path', async () => {
	const rootDir = path.fromNative(fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(), 'eco-node-fs-watch-file-'))));
	const watchedFile = path.join(rootDir, 'watched.ts');
	const fileSystem = new NodeFileSystem();
	const changes: Array<{ type: string; path: string }> = [];
	fs.writeFileSync(watchedFile, 'export const value = 1;', 'utf8');
	const watcher = fileSystem.watch([watchedFile], {
		onChange: (change) => changes.push(change),
		onError: (error) => {
			throw error;
		},
	});

	try {
		await watcher.ready;
		fs.writeFileSync(watchedFile, 'export const value = 2;', 'utf8');
		await eventually(() =>
			expect(
				changes.some(
					(change) =>
						(change.type === 'change' && change.path === watchedFile) ||
						(change.type === 'rescan' && change.path === rootDir),
				),
			).toBe(true),
		);
		expect(changes.filter(({ type, path: changePath }) => type === 'change' && changePath !== watchedFile)).toEqual(
			[],
		);
		expect(changes.filter(({ type, path: changePath }) => type === 'rescan' && changePath !== rootDir)).toEqual([]);
		expect(changes.length).toBeGreaterThan(0);
	} finally {
		await watcher.close();
		fs.rmSync(rootDir, { recursive: true, force: true });
	}
}, 20_000);

test('NodeFileSystem.watch adds existing paths to one running subscription', async () => {
	const rootDir = path.fromNative(fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(), 'eco-node-fs-watch-add-'))));
	const initialRoot = path.join(rootDir, 'initial');
	const addedRoot = path.join(rootDir, 'added');
	const firstAddedFile = path.join(addedRoot, 'first.ts');
	const secondAddedFile = path.join(addedRoot, 'second.ts');
	const fileSystem = new NodeFileSystem();
	fs.mkdirSync(initialRoot);
	fs.mkdirSync(addedRoot);
	fs.writeFileSync(firstAddedFile, 'export const first = 1;', 'utf8');
	fs.writeFileSync(secondAddedFile, 'export const second = 1;', 'utf8');
	const changes: Array<{ type: string; path: string }> = [];
	const watcher = fileSystem.watch([initialRoot], {
		onChange: (change) => changes.push(change),
		onError: (error) => {
			throw error;
		},
	});

	try {
		await watcher.ready;
		await watcher.add([firstAddedFile, secondAddedFile]);
		expect(changes).toEqual([]);
		fs.writeFileSync(secondAddedFile, 'export const second = 2;', 'utf8');
		await eventually(() =>
			expect(
				changes.some(
					(change) =>
						(change.type === 'change' && change.path === secondAddedFile) ||
						(change.type === 'rescan' && change.path === addedRoot),
				),
			).toBe(true),
		);
		await new Promise((resolve) => setTimeout(resolve, 100));
		expect(
			changes.filter(({ type, path: changePath }) => type === 'change' && changePath !== secondAddedFile),
		).toEqual([]);
		expect(changes.filter(({ type, path: changePath }) => type === 'rescan' && changePath !== addedRoot)).toEqual(
			[],
		);
		expect(changes.length).toBeGreaterThan(0);
	} finally {
		await watcher.close();
		fs.rmSync(rootDir, { recursive: true, force: true });
	}
}, 20_000);

test('NodeFileSystem.watch skips indexing an ignored root directory', async () => {
	const rootDir = path.fromNative(
		fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(), 'eco-node-fs-watch-ignore-root-'))),
	);
	const nestedFile = path.join(rootDir, 'nested', 'entry.ts');
	const fileSystem = new NodeFileSystem();
	fs.mkdirSync(path.dirname(nestedFile), { recursive: true });
	fs.writeFileSync(nestedFile, 'export {};', 'utf8');
	const ignoredPaths: string[] = [];
	const watcher = fileSystem.watch([rootDir], {
		onChange: () => {},
		onError: (error) => {
			throw error;
		},
		ignored: (watchedPath) => {
			ignoredPaths.push(watchedPath);
			return watchedPath === rootDir;
		},
	});

	try {
		await watcher.ready;
		expect(ignoredPaths).toContain(rootDir);
		expect(ignoredPaths).not.toContain(path.join(rootDir, 'nested'));
		expect(ignoredPaths).not.toContain(nestedFile);
	} finally {
		await watcher.close();
		fs.rmSync(rootDir, { recursive: true, force: true });
	}
}, 20_000);

test('NodeFileSystem.tempDir names an existing directory in the Ecopages path form', () => {
	const fileSystem = new NodeFileSystem();

	const dir = fileSystem.tempDir();

	expect(dir).toBe(path.fromNative(tmpdir()));
	expect(dir).not.toContain('\\');
	expect(fileSystem.isDirectory(dir)).toBe(true);
});

test('NodeFileSystem.linkDirectory links a directory, which reads and resolves through the link', () => {
	const fileSystem = new NodeFileSystem();
	const dir = fileSystem.mkdtemp(path.join(fileSystem.tempDir(), 'eco-link-'));
	try {
		const target = path.join(dir, 'target');
		const link = path.join(dir, 'link');
		fileSystem.write(path.join(target, 'app.mjs'), 'export default 1;\n');

		fileSystem.linkDirectory(target, link);

		expect(fileSystem.readFileSync(path.join(link, 'app.mjs'))).toBe('export default 1;\n');
		expect(fileSystem.realpath(path.join(link, 'app.mjs'))).toBe(fileSystem.realpath(path.join(target, 'app.mjs')));
		expect(() => fileSystem.linkDirectory(target, link)).toThrow();
		fileSystem.remove(link);
		expect(fileSystem.exists(path.join(target, 'app.mjs'))).toBe(true);
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
});
