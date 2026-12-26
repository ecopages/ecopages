import { randomUUID } from 'node:crypto';

/**
 * The app's database: a server-only module, on purpose without `.server` in its name.
 *
 * @remarks
 * `connection` shows how often the module was evaluated: it must stay the same on every page and in every call.
 */
export const connection = `DATABASE_MODULE_MARKER ${randomUUID().slice(0, 8)}`;

export type Product = { id: string; name: string; count: number; notes: string[] };

const products = new Map<string, Product>(
	['1', '2', '3'].map((id) => [
		id,
		{
			id,
			name: ['Kettle', 'Lamp', 'Chair'][Number(id) - 1],
			count: Number(id) * 7,
			notes: Array.from({ length: 200 }, (_, index) => `Delivery ${index + 1} of product ${id}`),
		},
	]),
);

export type Order = { id: string; owner: string; packed: number };

const orders = new Map<string, Order>([
	['7', { id: '7', owner: 'ana', packed: 0 }],
	['8', { id: '8', owner: 'ben', packed: 0 }],
]);

const later = <T>(value: T, ms = 5): Promise<T> => new Promise((resolve) => setTimeout(() => resolve(value), ms));

export const db = {
	product: (id: string) => later(products.get(id)),
	/** Every render of a part that calls this shows one less, so a new render on the server is visible. */
	async sellOne(id: string): Promise<Product> {
		const product = await later(products.get(id)!);
		product.count -= 1;
		return product;
	},
	orderOwner: async (id: string) => (await later(orders.get(id)))?.owner,
	/** Every render that calls this shows one more, so a new render on the server is visible. */
	async packOne(id: string): Promise<Order | undefined> {
		const order = await later(orders.get(id));
		if (order) order.packed += 1;
		return order;
	},
	slowTotal: (ms: number) => later(42, ms),
	async rename(id: string, name: string): Promise<boolean> {
		const product = await later(products.get(id));
		if (!product) return false;
		product.name = name;
		return true;
	},
};
