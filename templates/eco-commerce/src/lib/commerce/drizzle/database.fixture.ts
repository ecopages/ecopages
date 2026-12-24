import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { inject } from 'vitest';
import type { CatalogSizeName } from './seed/generator.ts';
import { openCatalogDatabase, type CatalogDatabase } from './database.server.ts';

/** A folder for one test's database files, which `vitest.global-setup.ts` deletes after the run. */
export function createTempDir(): string {
	return fileSystem.mkdtemp(path.join(inject('tempRoot'), 'test-'));
}

/** A seeded catalog in a temporary folder, for tests. */
export function openTestCatalog(sizeName: CatalogSizeName = 'small'): Promise<CatalogDatabase> {
	return openCatalogDatabase({ url: path.toFileUrl(path.join(createTempDir(), 'catalog.db')).href, sizeName });
}
