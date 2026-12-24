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
 * The teardown runs once the workers that opened the files have ended.
 */
export default function setup(project: TestProject): () => void {
	const tempRoot = fileSystem.mkdtemp(path.join(fileSystem.tempDir(), 'eco-commerce-'));
	project.provide('tempRoot', tempRoot);
	return () => fileSystem.remove(tempRoot);
}
