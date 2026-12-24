import { execFile } from 'node:child_process';
import { fileSystem } from '@ecopages/file-system';
import { createClient } from '@libsql/client';
import { path } from '@ecopages/file-system/path';
import { count, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/libsql';
import { migrate as migrateWithDrizzle } from 'drizzle-orm/libsql/migrator';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { CATALOG_SIZES, generateCatalog, type CatalogSize } from './seed/generator.ts';
import { createTempDir } from './database.fixture.ts';
import { openCatalogDatabase, resolveDatabaseUrl } from './database.server.ts';
import { migrate } from './migrate.server.ts';
import { migrations } from './migrations.generated.ts';
import { carts, catalogMeta, products } from './schema.ts';

vi.mock('./migrate.server.ts', async (importOriginal) => {
	const original = await importOriginal<typeof import('./migrate.server.ts')>();
	return { ...original, migrate: vi.fn(original.migrate) };
});

vi.mock('./seed/generator.ts', async (importOriginal) => {
	const original = await importOriginal<typeof import('./seed/generator.ts')>();
	return { ...original, generateCatalog: vi.fn(original.generateCatalog) };
});

function productTotal(size: CatalogSize): number {
	return (
		size.collections * size.categoriesPerCollection * size.subcategoriesPerCategory * size.productsPerSubcategory
	);
}

describe('resolveDatabaseUrl', () => {
	test('defaults to a local file in the app folder', () => {
		expect(resolveDatabaseUrl({})).toBe(path.toFileUrl(path.resolve(path.cwd(), '.data/catalog.db')).href);
	});

	test('resolves a relative file URL against the app folder and keeps absolute and remote URLs', () => {
		expect(resolveDatabaseUrl({ DATABASE_URL: 'file:db/store.db' })).toBe(
			path.toFileUrl(path.resolve(path.cwd(), 'db/store.db')).href,
		);
		expect(resolveDatabaseUrl({ DATABASE_URL: 'file:///srv/store.db' })).toBe('file:///srv/store.db');
		expect(resolveDatabaseUrl({ DATABASE_URL: 'libsql://store-acme.turso.io' })).toBe(
			'libsql://store-acme.turso.io',
		);
	});
});

describe('openCatalogDatabase', () => {
	let temp: ReturnType<typeof createTempDir>;
	let filePath: string;

	beforeEach(() => {
		temp = createTempDir();
		filePath = path.join(temp.dir, 'nested', 'catalog.db');
	});

	afterEach(() => temp.remove());

	test('creates and seeds the database when the file is missing', async () => {
		const { db, close } = await openCatalogDatabase({
			url: path.toFileUrl(filePath).href,
			sizeName: 'small',
		});
		const [row] = await db.select({ value: count() }).from(products);
		close();

		expect(fileSystem.exists(filePath)).toBe(true);
		expect(row?.value).toBe(productTotal(CATALOG_SIZES.small));
	});

	test('reuses a database seeded with the same size', async () => {
		const first = await openCatalogDatabase({
			url: path.toFileUrl(filePath).href,
			sizeName: 'small',
		});
		await first.db.insert(catalogMeta).values({ key: 'marker', value: 'kept' });
		first.close();

		const { db, close } = await openCatalogDatabase({
			url: path.toFileUrl(filePath).href,
			sizeName: 'small',
		});
		const [marker] = await db.select().from(catalogMeta).where(eq(catalogMeta.key, 'marker'));
		close();

		expect(marker?.value).toBe('kept');
	});

	test('regenerates the catalog when the size changes', async () => {
		(await openCatalogDatabase({ url: path.toFileUrl(filePath).href, sizeName: 'small' })).close();

		const { db, close } = await openCatalogDatabase({
			url: path.toFileUrl(filePath).href,
			sizeName: 'medium',
		});
		const [meta] = await db.select().from(catalogMeta).where(eq(catalogMeta.key, 'size'));
		const [row] = await db.select({ value: count() }).from(products);
		close();

		expect(meta?.value).toBe('medium');
		expect(row?.value).toBe(productTotal(CATALOG_SIZES.medium));
	});

	test('a database that Drizzle migrated gets only the migrations it does not have', async () => {
		const client = createClient({ url: 'file::memory:' });
		const later = { sql: ['CREATE TABLE later (id INTEGER)'], bps: true, folderMillis: Date.now(), hash: 'later' };
		const recorded = async () =>
			(await client.execute('SELECT hash FROM __drizzle_migrations ORDER BY created_at')).rows.map(
				(row) => row.hash,
			);
		await migrateWithDrizzle(drizzle(client), {
			migrationsFolder: path.join(path.fromNative(import.meta.dirname), 'migrations'),
		});
		const before = await recorded();

		await migrate(client, migrations);
		expect(await recorded()).toEqual(before);

		await migrate(client, [...migrations, later]);
		await migrate(client, [...migrations, later]);
		expect(await recorded()).toEqual([...before, 'later']);
		client.close();
	});

	test('a migration that lost a race to another process is retried once and then succeeds', async () => {
		vi.mocked(migrate).mockClear();
		vi.mocked(migrate).mockImplementationOnce(async () => {
			throw new Error('SQLITE_ERROR: table `cart_lines` already exists');
		});

		const { db, close } = await openCatalogDatabase({
			url: path.toFileUrl(filePath).href,
			sizeName: 'small',
		});
		const [row] = await db.select({ value: count() }).from(products);
		close();

		expect(vi.mocked(migrate)).toHaveBeenCalledTimes(2);
		expect(row?.value).toBe(productTotal(CATALOG_SIZES.small));
	});

	test('any other migration error is reported at once, without a retry', async () => {
		vi.mocked(migrate).mockClear();
		vi.mocked(migrate).mockRejectedValueOnce(new Error('SQLITE_READONLY: attempt to write a readonly database'));

		await expect(
			openCatalogDatabase({
				url: path.toFileUrl(filePath).href,
				sizeName: 'small',
			}),
		).rejects.toThrow(/SQLITE_READONLY/u);
		expect(vi.mocked(migrate)).toHaveBeenCalledTimes(1);
	});

	test('an unseeded file is seeded in place, so a connection already open on it sees the catalog', async () => {
		fileSystem.ensureDir(path.dirname(filePath));
		const holder = createClient({ url: path.toFileUrl(filePath).href });
		await migrate(holder, migrations);

		const { close } = await openCatalogDatabase({
			url: path.toFileUrl(filePath).href,
			sizeName: 'small',
		});
		const { rows } = await holder.execute('SELECT count(*) AS total FROM products');
		close();
		holder.close();

		expect(rows[0]?.total).toBe(productTotal(CATALOG_SIZES.small));
	});

	test('a file written by another schema fails to open and is left as it is', async () => {
		fileSystem.ensureDir(path.dirname(filePath));
		const client = createClient({ url: path.toFileUrl(filePath).href });
		await client.execute('CREATE TABLE products (id INTEGER PRIMARY KEY, title TEXT)');
		await client.execute("INSERT INTO products VALUES (1, 'kept')");
		client.close();

		await expect(openCatalogDatabase({ url: path.toFileUrl(filePath).href, sizeName: 'small' })).rejects.toThrow();

		const check = createClient({ url: path.toFileUrl(filePath).href });
		const { rows } = await check.execute('SELECT title FROM products');
		check.close();
		expect(rows.map((row) => row.title)).toEqual(['kept']);
	});

	test('reseeding for another size clears the carts', async () => {
		const first = await openCatalogDatabase({
			url: path.toFileUrl(filePath).href,
			sizeName: 'small',
		});
		await first.db.insert(carts).values({ id: '00000000-0000-4000-8000-000000000000', updatedAt: Date.now() });
		first.close();

		const { db, close } = await openCatalogDatabase({
			url: path.toFileUrl(filePath).href,
			sizeName: 'medium',
		});
		const remaining = await db.select().from(carts);
		close();

		expect(remaining).toEqual([]);
	});

	test('a seed that fails partway rolls back whole, and the next open seeds cleanly', async () => {
		vi.mocked(generateCatalog).mockImplementationOnce((size) => {
			const catalog = generateCatalog(size);
			const duplicate = { ...catalog.products[0]!, id: catalog.products.length + 1 };
			return { ...catalog, products: [...catalog.products, duplicate] };
		});

		await expect(
			openCatalogDatabase({
				url: path.toFileUrl(filePath).href,
				sizeName: 'small',
			}),
		).rejects.toThrow();
		const check = createClient({ url: path.toFileUrl(filePath).href });
		const { rows } = await check.execute('SELECT count(*) AS total FROM products');
		check.close();
		expect(rows[0]?.total).toBe(0);

		const { db, close } = await openCatalogDatabase({
			url: path.toFileUrl(filePath).href,
			sizeName: 'small',
		});
		const [row] = await db.select({ value: count() }).from(products);
		close();
		expect(row?.value).toBe(productTotal(CATALOG_SIZES.small));
		expect(fileSystem.readdir(path.dirname(filePath)).map((entry) => entry.name)).toEqual(['catalog.db']);
	});

	test('still waits for a lock after the seed transaction', async () => {
		const { db, close } = await openCatalogDatabase({
			url: path.toFileUrl(filePath).href,
			sizeName: 'small',
		});

		try {
			expect(await db.all(sql`PRAGMA busy_timeout`)).toEqual([{ timeout: 60_000 }]);
		} finally {
			close();
		}
	});

	test('a transaction takes the write lock before its first statement', async () => {
		const first = await openCatalogDatabase({
			url: path.toFileUrl(filePath).href,
			sizeName: 'small',
		});
		const other = createClient({ url: path.toFileUrl(filePath).href });

		try {
			await first.db.transaction(async () => {
				await expect(other.execute('BEGIN IMMEDIATE')).rejects.toMatchObject({ code: 'SQLITE_BUSY' });
			});
		} finally {
			other.close();
			first.close();
		}
	});

	test('processes that open one missing file at once seed it once and keep each other carts', async () => {
		const script = path.join(path.fromNative(import.meta.dirname), 'open-and-mark.fixture.ts');
		const cartIds = ['cart-a', 'cart-b', 'cart-c'];

		await Promise.all(
			cartIds.map(
				(cartId) =>
					new Promise<void>((resolve, reject) => {
						execFile(
							process.execPath,
							[script, path.toFileUrl(filePath).href, 'medium', cartId],
							(error, _stdout, stderr) =>
								error ? reject(new Error(stderr || error.message)) : resolve(),
						);
					}),
			),
		);

		const { db, close } = await openCatalogDatabase({
			url: path.toFileUrl(filePath).href,
			sizeName: 'medium',
		});
		const [total] = await db.select({ value: count() }).from(products);
		const kept = await db.select().from(carts);
		close();
		expect(total?.value).toBe(productTotal(CATALOG_SIZES.medium));
		expect(kept.map((cart) => cart.id).sort()).toEqual(cartIds);
	});
});
