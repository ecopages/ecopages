import { rm } from 'node:fs/promises';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
	interface ProvidedContext {
		/** The folder that holds the database files of every test of the run. */
		tempRoot: string;
	}
}

/**
 * Makes one folder for the tests' database files and deletes it after the last test.
 *
 * @remarks
 * A test cannot delete its own folder on Windows: right after the database's `close()`, Windows refuses with `EPERM`.
 * Vitest runs this teardown before it ends the workers that opened the files, so a refusal is possible here too, and
 * the deletion is tried again for a few seconds.
 */
export default function setup(project: TestProject): () => Promise<void> {
	const tempRoot = fileSystem.mkdtemp(path.join(fileSystem.tempDir(), 'eco-commerce-'));
	project.provide('tempRoot', tempRoot);
	return () => rm(tempRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
