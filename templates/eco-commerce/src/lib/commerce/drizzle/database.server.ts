import { createClient, type Client } from '@libsql/client';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { inArray } from 'drizzle-orm';
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql';
import { migrate } from 'drizzle-orm/libsql/migrator';
import * as schema from './schema.ts';
import { CATALOG_VERSION, generateCatalog, resolveCatalogSize, type CatalogSizeName } from './seed/generator.ts';

export type CatalogDb = LibSQLDatabase<typeof schema>;

export type CatalogDatabase = {
	db: CatalogDb;
	close: () => void;
};

export type OpenCatalogDatabaseOptions = {
	/** A libSQL URL: `file:` for a local file, or `libsql://` / `https://` for a remote database such as Turso. */
	url: string;
	authToken?: string;
	migrationsFolder: string;
	sizeName: CatalogSizeName;
};

/** Rows per insert statement, well under SQLite's bound-parameter limit for the widest table. */
const INSERT_CHUNK = 500;

/** How long a connection to a local file waits for a lock another process holds, which is at least a seed. */
const LOCK_WAIT_MS = 60_000;

/** Where the migrations live, relative to the app root. */
const MIGRATIONS_FOLDER = 'src/lib/commerce/drizzle/migrations';

/**
 * @remarks
 * `timeout` is the busy timeout of every connection the client opens. A `PRAGMA busy_timeout` would set it on
 * the first connection only: `transaction()` takes that connection and the client opens a new one after it.
 * Remote clients ignore it.
 */
function connect(url: string, authToken?: string): { client: Client; db: CatalogDb } {
	const client = createClient({ url, authToken, timeout: LOCK_WAIT_MS });
	return { client, db: drizzle(client, { schema }) };
}

async function insertInChunks<T>(rows: T[], insert: (chunk: T[]) => Promise<unknown>): Promise<void> {
	for (let start = 0; start < rows.length; start += INSERT_CHUNK) {
		await insert(rows.slice(start, start + INSERT_CHUNK));
	}
}

/**
 * Whether a migration failed on an object that exists, which is what its batch reports when another process applied
 * the same migration after this one checked.
 */
function isAlreadyExistsError(error: unknown): boolean {
	return error instanceof Error && /already exists/u.test(error.message);
}

/**
 * Applies the pending migrations.
 *
 * @remarks
 * Another process may apply them between this one's check and its batch, which then fails with an "already exists"
 * error. Only that error is retried, once: migrating is a no-op after the other process's migration, so the second
 * attempt settles it. Any other error is rethrown at once, and a file written by another schema, which also
 * reports "already exists", fails the second attempt too and reports that error.
 */
async function applyMigrations(db: CatalogDb, migrationsFolder: string): Promise<void> {
	try {
		await migrate(db, { migrationsFolder });
	} catch (error) {
		if (!isAlreadyExistsError(error)) throw error;
		await migrate(db, { migrationsFolder });
	}
}

async function isSeededWith(db: Pick<CatalogDb, 'select'>, sizeName: CatalogSizeName): Promise<boolean> {
	const rows = await db
		.select()
		.from(schema.catalogMeta)
		.where(inArray(schema.catalogMeta.key, ['size', 'version']));
	const meta = new Map(rows.map((row) => [row.key, row.value]));
	return meta.get('size') === sizeName && meta.get('version') === String(CATALOG_VERSION);
}

/**
 * Replaces every catalog row with a freshly generated catalog, in place, unless another process has already
 * seeded the size asked for.
 *
 * @remarks
 * The check outside the transaction only spares the lock when the database is current. The one that decides is
 * inside it: `@libsql/client` begins a `write` transaction, which is `BEGIN IMMEDIATE` and takes the write lock
 * before the first statement (Drizzle's `behavior` option is ignored by its libSQL driver, and
 * `database.server.test.ts` pins this), so of two processes that seed at once the second waits for the first,
 * finds the catalog it needs and leaves it, and the carts, alone. A failed seed rolls back whole.
 */
async function seedIfNeeded(db: CatalogDb, { sizeName }: Pick<OpenCatalogDatabaseOptions, 'sizeName'>): Promise<void> {
	if (await isSeededWith(db, sizeName)) return;
	await db.transaction(async (tx) => {
		if (await isSeededWith(tx, sizeName)) return;
		const catalog = generateCatalog(resolveCatalogSize(sizeName).size);
		await tx.delete(schema.cartLines);
		await tx.delete(schema.carts);
		await tx.delete(schema.products);
		await tx.delete(schema.subcategories);
		await tx.delete(schema.categories);
		await tx.delete(schema.collections);
		await tx.delete(schema.catalogMeta);
		await insertInChunks(catalog.collections, (chunk) => tx.insert(schema.collections).values(chunk));
		await insertInChunks(catalog.categories, (chunk) => tx.insert(schema.categories).values(chunk));
		await insertInChunks(catalog.subcategories, (chunk) => tx.insert(schema.subcategories).values(chunk));
		await insertInChunks(catalog.products, (chunk) => tx.insert(schema.products).values(chunk));
		await tx.insert(schema.catalogMeta).values([
			{ key: 'size', value: sizeName },
			{ key: 'version', value: String(CATALOG_VERSION) },
		]);
	});
}

/**
 * Opens the catalog database, creating and seeding it first when needed.
 *
 * @remarks
 * Seeds when the database is empty or was seeded with another size or generator version, so changing
 * `CATALOG_SIZE` takes effect on the next start; reseeding clears the carts, whose lines name variants of the old
 * catalog. Pending migrations run on every open. A local file and a remote database are migrated and seeded the
 * same way, in place, so no process ever replaces a file another one has open. A file written by another schema
 * fails its migration: delete it to regenerate the catalog.
 *
 * A local file waits up to {@link LOCK_WAIT_MS} for a lock another process holds, such as its seed, instead of
 * failing with `SQLITE_BUSY`. SQLite waits by blocking the thread, so two opens of one file inside one process
 * cannot overlap; the app opens each database once (see {@link getCatalogDb}).
 */
export async function openCatalogDatabase(options: OpenCatalogDatabaseOptions): Promise<CatalogDatabase> {
	const isFile = options.url.startsWith('file:');
	if (isFile) fileSystem.ensureDir(path.dirname(path.fromFileUrl(options.url)));
	const { client, db } = connect(options.url, options.authToken);
	try {
		await applyMigrations(db, options.migrationsFolder);
		await seedIfNeeded(db, options);
	} catch (error) {
		client.close();
		throw error;
	}
	return { db, close: () => client.close() };
}

/**
 * Reads `DATABASE_URL`, resolving a relative `file:` path against the app root.
 *
 * @remarks
 * The app root is the working directory, as for `eco.config.ts`: the production server runs from a bundle in
 * `dist/server/`, where a path relative to this module would point inside the build output.
 */
export function resolveDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
	const url = env.DATABASE_URL || 'file:.data/catalog.db';
	if (!url.startsWith('file:') || url.startsWith('file:///')) return url;
	return path.toFileUrl(path.resolve(path.cwd(), url.slice('file:'.length))).href;
}

const REGISTRY_KEY = Symbol.for('commerce.drizzle-database');

type RegistryHolder = { [REGISTRY_KEY]?: Map<string, Promise<CatalogDatabase>> };

/**
 * Returns the app's catalog database, opened once per process.
 *
 * @remarks
 * The registry lives on `globalThis` because `ecopages dev` builds each Page and Endpoint module with its own
 * copy of the app modules it imports, so this module is evaluated once per route (measured: four evaluations
 * for four routes); `ecopages start` evaluates it once. Sharing the registry keeps one client and one seeding
 * run per database in both.
 */
export function getCatalogDb(env: NodeJS.ProcessEnv = process.env): Promise<CatalogDb> {
	const url = resolveDatabaseUrl(env);
	const registry = ((globalThis as RegistryHolder)[REGISTRY_KEY] ??= new Map<string, Promise<CatalogDatabase>>());
	let pending = registry.get(url);
	if (!pending) {
		pending = openCatalogDatabase({
			url,
			authToken: env.DATABASE_AUTH_TOKEN || undefined,
			migrationsFolder: path.resolve(path.cwd(), MIGRATIONS_FOLDER),
			sizeName: resolveCatalogSize(env.CATALOG_SIZE).name,
		});
		pending.catch(() => registry.delete(url));
		registry.set(url, pending);
	}
	return pending.then(({ db }) => db);
}
