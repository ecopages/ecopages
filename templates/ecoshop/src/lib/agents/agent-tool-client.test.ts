import { afterEach, describe, expect, it, vi } from 'vitest';
import { CART_CHANGE_EVENT } from '../cart/cart-events';
import { callAgentTool } from './agent-tool-client';

const navigate = vi.hoisted(() => vi.fn(async () => {}));

vi.mock('@ecopages/browser-router/client', () => ({ createRouter: () => ({ navigate }) }));

type Captured = { url: string; init: RequestInit };

function stubPage(pathname: string, body: unknown) {
	const captured: Captured[] = [];
	const events: Array<{ type: string; detail: unknown }> = [];
	vi.stubGlobal('location', { pathname, href: `https://shop.test${pathname}` });
	vi.stubGlobal('window', {
		dispatchEvent: (event: CustomEvent) => {
			events.push({ type: event.type, detail: event.detail });
			return true;
		},
	});
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string, init: RequestInit) => {
			captured.push({ url, init });
			return Response.json(body);
		}),
	);
	return { captured, events };
}

afterEach(() => {
	navigate.mockClear();
	vi.unstubAllGlobals();
});

describe('callAgentTool', () => {
	it('runs the tool for the current product and updates the header count before it returns', async () => {
		const page = stubPage('/products/field-shirt', {
			result: { content: [{ type: 'text', text: 'ok' }], structuredContent: { item_count: 2 } },
			cart: { totalQuantity: 2, subtotal: '$136.00' },
		});
		const onCartChange = vi.fn();

		const result = await callAgentTool('add_to_cart', { quantity: 2 }, new AbortController().signal, {
			onCartChange,
		});

		expect(page.captured[0]?.url).toBe('/api/agent-tools/add_to_cart?product=field-shirt');
		expect(JSON.parse(String(page.captured[0]?.init.body))).toEqual({ quantity: 2 });
		expect(page.events).toEqual([{ type: CART_CHANGE_EVENT, detail: { totalQuantity: 2, subtotal: '$136.00' } }]);
		expect(onCartChange).toHaveBeenCalledOnce();
		expect(result.structuredContent).toEqual({ item_count: 2 });
	});

	it('opens the page the tool named', async () => {
		const page = stubPage('/', {
			result: { content: [{ type: 'text', text: 'Opening' }], structuredContent: {} },
			navigateTo: 'https://shop.test/collections/home',
		});

		await callAgentTool('browse_store', { collection: 'home', navigate: true }, new AbortController().signal);

		expect(navigate).toHaveBeenCalledWith('https://shop.test/collections/home');
		expect(page.events).toEqual([]);
	});

	it('updates the header count, then starts the navigation, and returns the result last', async () => {
		const page = stubPage('/products/field-shirt', {
			result: { content: [{ type: 'text', text: 'ok' }], structuredContent: {} },
			cart: { totalQuantity: 1, subtotal: '$68.00' },
			navigateTo: '/cart',
		});
		const order: string[] = [];
		navigate.mockImplementationOnce(async () => {
			order.push('navigate');
		});

		const returned = callAgentTool('add_to_cart', {}, new AbortController().signal, {
			onCartChange: () => order.push('onCartChange'),
		}).then(() => order.push('returned'));
		await returned;

		expect(page.events.map((event) => event.type)).toEqual([CART_CHANGE_EVENT]);
		expect(order).toEqual(['onCartChange', 'navigate', 'returned']);
	});

	it('leaves the navigation to the host that already shows the page', async () => {
		stubPage('/products/field-shirt', {
			result: { content: [{ type: 'text', text: 'Opening' }], structuredContent: {} },
			navigateTo: '/products/field-shirt?variant=l',
		});
		const showsPage = vi.fn(() => true);

		await callAgentTool('show_variant', {}, new AbortController().signal, { showsPage });

		expect(showsPage).toHaveBeenCalledWith('/products/field-shirt?variant=l');
		expect(navigate).not.toHaveBeenCalled();
	});

	it('still opens the page when the host does not show it', async () => {
		stubPage('/products/field-shirt', {
			result: { content: [{ type: 'text', text: 'Opening' }], structuredContent: {} },
			navigateTo: '/products/linen-overshirt?variant=m',
		});

		await callAgentTool('show_variant', {}, new AbortController().signal, { showsPage: () => false });

		expect(navigate).toHaveBeenCalledWith('/products/linen-overshirt?variant=m');
	});

	it('opens the cart page again after a cart change', async () => {
		stubPage('/cart/', {
			result: { content: [{ type: 'text', text: 'ok' }], structuredContent: {} },
			cart: { totalQuantity: 0, subtotal: null },
		});

		await callAgentTool('cancel_cart', {}, new AbortController().signal);

		expect(navigate).toHaveBeenCalledWith('https://shop.test/cart/', { replace: true });
	});

	it('leaves the cart page alone when a call changes nothing', async () => {
		const page = stubPage('/cart/', { result: { content: [{ type: 'text', text: 'ok' }], structuredContent: {} } });

		await callAgentTool('get_cart', {}, new AbortController().signal);

		expect(navigate).not.toHaveBeenCalled();
		expect(page.events).toEqual([]);
	});

	it('rejects when the store cannot run the tool', async () => {
		stubPage('/', {});
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response('', { status: 404 })),
		);

		await expect(callAgentTool('drop_tables', {}, new AbortController().signal)).rejects.toThrow(/404/u);
	});
});
