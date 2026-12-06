/**
 * @module @ecopages/file-system/adapters/node
 * @description Node.js file system adapter using node:fs/promises.glob(), crypto, and node:fs.
 */

import crypto from 'node:crypto';
import {
	access as accessAsync,
	cp as cpAsync,
	glob as globAsync,
	readFile as readFileAsync,
	writeFile as writeFileAsync,
} from 'node:fs/promises';
import { readdirSync, realpathSync, statSync } from 'node:fs';
import { path } from '../path.ts';
import type { FileSystem, FileWatcher, GlobOptions, WatchOptions } from '../types.ts';
import { BaseFileSystem } from '../utils/common.ts';
import { RecursiveFileWatcher } from './recursive-file-watcher.ts';

async function collectGlobMatches(pattern: string, options: GlobOptions): Promise<string[]> {
	const matches: string[] = [];

	for await (const entry of globAsync(pattern, {
		cwd: options.cwd ?? path.cwd(),
		exclude: options.ignore,
	})) {
		matches.push(path.fromNative(entry));
	}

	return matches;
}

/**
 * The files under `cwd` that match `patterns`, entering linked folders, each named by its path relative to `cwd`
 * through the link.
 *
 * @remarks
 * Node's `fs.glob` does not enter a linked folder, so this walks the tree and matches each path as `fs.glob` matches
 * it (`path.matchesGlob`, which also skips dot files). `ancestors` holds the real path of every folder the walk is
 * inside, so a link back to one of them fails instead of looping.
 */
function collectFollowedMatches(patterns: string[], options: GlobOptions): string[] {
	const cwd = path.resolve(options.cwd ?? path.cwd());
	const ignore = options.ignore ?? [];
	const matches = (relative: string, globs: string[]) => globs.some((glob) => path.matchesGlob(relative, glob));
	const found: string[] = [];
	const walk = (dir: string, relativeDir: string, ancestors: readonly string[]): void => {
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			const absolute = path.join(dir, entry.name);
			const relative = relativeDir ? `${relativeDir}/${entry.name}` : entry.name;
			if (matches(relative, ignore)) continue;
			const isDirectory = entry.isSymbolicLink() ? isLinkedDirectory(absolute) : entry.isDirectory();
			if (!isDirectory) {
				if (matches(relative, patterns)) found.push(relative);
				continue;
			}
			const real = path.fromNative(realpathSync(absolute));
			if (ancestors.includes(real)) {
				throw new Error(
					`${absolute} leads back to ${real}, a folder the glob is already inside, so following links there would never end. Remove the link that closes the loop.`,
				);
			}
			if (entry.isSymbolicLink() && typeof options.followSymlinks === 'function') {
				options.followSymlinks(relative, real);
			}
			walk(absolute, relative, [...ancestors, real]);
		}
	};
	walk(cwd, '', [path.fromNative(realpathSync(cwd))]);
	return found;
}

/** Whether the link at `linkPath` leads to a folder; a link to nothing leads to none. */
function isLinkedDirectory(linkPath: string): boolean {
	try {
		return statSync(linkPath).isDirectory();
	} catch (error) {
		if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false;
		throw error;
	}
}

/**
 * Node.js implementation of the FileSystem interface.
 */
export class NodeFileSystem extends BaseFileSystem implements FileSystem {
	async existsAsync(filePath: string): Promise<boolean> {
		try {
			await accessAsync(filePath);
			return true;
		} catch {
			return false;
		}
	}

	async readFile(filePath: string): Promise<string> {
		try {
			this.verifyFileExists(filePath);
			return await readFileAsync(filePath, 'utf-8');
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			throw new Error(`Error reading file: ${filePath}, ${message}`);
		}
	}

	async writeAsync(filepath: string, contents: string | Buffer): Promise<void> {
		try {
			await this.ensureDirAsync(path.dirname(filepath));
			await writeFileAsync(filepath, contents);
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			throw new Error(`Error writing file: ${filepath}. Cause: ${message}`, { cause: error });
		}
	}

	async copyFileAsync(source: string, destination: string): Promise<void> {
		await cpAsync(source, destination);
	}

	async glob(patterns: string[], options: GlobOptions = {}): Promise<string[]> {
		if (options.followSymlinks) return collectFollowedMatches(patterns, options);
		const files = await Promise.all(patterns.map((pattern) => collectGlobMatches(pattern, options)));
		return Array.from(new Set(files.flat()));
	}

	watch(paths: readonly string[], options: WatchOptions): FileWatcher {
		return new RecursiveFileWatcher(paths, options);
	}

	hash(filePath: string): string {
		try {
			const buffer = this.readFileAsBuffer(filePath);
			return crypto.createHash('sha256').update(buffer).digest('hex');
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			throw new Error(`Error hashing file: ${filePath}. Cause: ${message}`);
		}
	}
}

/**
 * Singleton instance for Node.js runtime.
 */
export const nodeFs: NodeFileSystem = new NodeFileSystem();
