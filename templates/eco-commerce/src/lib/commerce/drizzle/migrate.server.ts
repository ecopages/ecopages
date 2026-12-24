import type { Client } from '@libsql/client';
import type { MigrationMeta } from 'drizzle-orm/migrator';

/**
 * Applies the migrations a database does not have yet, in one batch.
 *
 * @remarks
 * Drizzle's own `migrate()` reads the `.sql` files at run time, which a deployed `dist/` does not hold. This one takes
 * them from `migrations.generated.ts` and keeps the same `__drizzle_migrations` table, so `drizzle-kit migrate` and
 * databases that Drizzle migrated still work.
 */
export async function migrate(client: Client, migrations: MigrationMeta[]): Promise<void> {
	await client.execute(
		'CREATE TABLE IF NOT EXISTS __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)',
	);
	const { rows } = await client.execute('SELECT max(created_at) AS latest FROM __drizzle_migrations');
	const latest = Number(rows[0]?.latest ?? 0);
	const pending = migrations.filter((migration) => migration.folderMillis > latest);
	if (pending.length === 0) return;
	await client.migrate(
		pending.flatMap(({ sql, hash, folderMillis }) => [
			...sql,
			{ sql: 'INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)', args: [hash, folderMillis] },
		]),
	);
}
