import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from './path.ts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nodeFs } from './adapters/node.ts';
import { fileSystem, installFileSystem } from './install.ts';
import { createRecordingFileSystem } from './recording-file-system.ts';
import type { FileSystem } from './types.ts';

describe('recording file system', () => {
	const restoreFns: Array<() => void> = [];
	const tempDirs: string[] = [];

	afterEach(() => {
		while (restoreFns.length > 0) restoreFns.pop()?.();
		for (const tempDir of tempDirs.splice(0)) nodeFs.remove(tempDir);
	});

	it('records path arguments forwarded to the inner file system', () => {
		const rootDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-fs-record-')));
		tempDirs.push(rootDir);
		const filePath = path.join(rootDir, 'note.txt');
		writeFileSync(filePath, 'hello', 'utf8');

		const recording = createRecordingFileSystem(nodeFs);
		restoreFns.push(installFileSystem(recording));

		expect(fileSystem.exists(filePath)).toBe(true);
		expect(fileSystem.readFileSync(filePath)).toBe('hello');

		expect(recording.recordedPaths).toEqual([filePath, filePath]);
	});

	it('restores the previous file system after install', () => {
		const recording = createRecordingFileSystem(nodeFs);
		const restore = installFileSystem(recording);
		restore();

		const rootDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-fs-restore-')));
		tempDirs.push(rootDir);
		const filePath = path.join(rootDir, 'note.txt');
		writeFileSync(filePath, 'hello', 'utf8');

		fileSystem.readFileSync(filePath);
		expect(recording.recordedPaths).toEqual([]);
	});

	it('passes the time the caller read the added files on to the inner watcher', async () => {
		const add = vi.fn(async () => {});
		const inner = Object.create(nodeFs) as FileSystem;
		inner.watch = () => ({ ready: Promise.resolve(), add, close: async () => {} });
		const recording = createRecordingFileSystem(inner);

		await recording.watch(['/a'], { onChange: () => {}, onError: () => {} }).add(['/b'], 1000);

		expect(add).toHaveBeenCalledWith(['/b'], 1000);
		expect(recording.recordedPaths).toEqual(['/a', '/b']);
	});
});
