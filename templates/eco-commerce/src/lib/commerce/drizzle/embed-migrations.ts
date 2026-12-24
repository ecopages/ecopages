import { createHash } from 'node:crypto';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { readMigrationFiles, type MigrationMeta } from 'drizzle-orm/migrator';

const folder = path.fromNative(import.meta.dirname);

export const generatedModulePath = path.join(folder, 'migrations.generated.ts');

const BREAKPOINT = '--> statement-breakpoint';

/** The migration as a checkout with LF line endings holds it. Drizzle's hash is the SHA-256 of the file's text. */
function withLf(migration: MigrationMeta): MigrationMeta {
	const text = migration.sql.join(BREAKPOINT).replaceAll('\r\n', '\n');
	return { ...migration, sql: text.split(BREAKPOINT), hash: createHash('sha256').update(text).digest('hex') };
}

/**
 * The source of `migrations.generated.ts`: every migration in `migrations/`, which a build bundles as code.
 *
 * @remarks
 * It is the same on every platform: Git on Windows may check the SQL files out with CRLF.
 */
export function renderMigrationsModule(migrationsFolder = path.join(folder, 'migrations')): string {
	const migrations = readMigrationFiles({ migrationsFolder }).map(withLf);
	return `import type { MigrationMeta } from 'drizzle-orm/migrator';

/** Written by \`pnpm db:generate\` from \`migrations/\`. Do not edit. */
// prettier-ignore
export const migrations: MigrationMeta[] = ${JSON.stringify(migrations, null, '\t')};
`;
}

if (import.meta.main) fileSystem.write(generatedModulePath, renderMigrationsModule());
