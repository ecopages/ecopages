import { sql } from 'drizzle-orm';
import { path } from '@ecopages/file-system/path';
import { openCatalogDatabase } from './database.server.ts';
import { carts } from './schema.ts';

/**
 * Opens the catalog database named by the arguments, as a second process would, then adds a cart.
 *
 * @remarks
 * `database.server.test.ts` runs two of these at once. The cart is there to be lost: a process that replaced the
 * database after this one had seeded it would take the cart with it.
 */
const [url, sizeName, cartId] = process.argv.slice(2) as [string, 'small' | 'medium' | 'large', string];
const { db, close } = await openCatalogDatabase({
	url,
	sizeName,
	migrationsFolder: path.resolve(path.fromNative(import.meta.dirname), './migrations'),
});
await db.run(sql`PRAGMA busy_timeout = 10000`);
await db.insert(carts).values({ id: cartId, updatedAt: Date.now() });
close();
