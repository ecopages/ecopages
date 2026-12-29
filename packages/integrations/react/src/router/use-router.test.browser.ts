import { createElement } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { useRouter } from '@ecopages/react/router';
import { EcoRouter, PageContent } from './router.ts';
import { useRouterTestEnvironment, waitUntil } from './react-router.test-helpers.ts';

const RouterButton = () => {
	const { isNavigating } = useRouter();
	return createElement('button', { disabled: isNavigating }, isNavigating ? 'Loading' : 'Go');
};

describe('useRouter in the browser', () => {
	const ctx = useRouterTestEnvironment();

	it('hydrates what the server rendered without an EcoRouter', async () => {
		ctx.container.innerHTML = '<button>Go</button>';
		const serverButton = ctx.container.querySelector('button');
		const onRecoverableError = vi.fn();

		ctx.root = hydrateRoot(
			ctx.container,
			createElement(EcoRouter, {
				page: RouterButton,
				pageProps: {},
				options: { viewTransitions: false },
				// oxlint-disable-next-line no-children-prop
				children: createElement(PageContent),
			}),
			{ onRecoverableError },
		);
		await ctx.ready();

		expect(ctx.container.querySelector('button')).toBe(serverButton);
		expect(onRecoverableError).not.toHaveBeenCalled();
	});

	it('throws where no client router runs', async () => {
		const onUncaughtError = vi.fn();

		ctx.root = createRoot(ctx.container, { onUncaughtError });
		ctx.root.render(createElement(RouterButton));

		await waitUntil(() => expect(onUncaughtError).toHaveBeenCalledOnce());
		expect(onUncaughtError.mock.calls[0]?.[0]).toMatchObject({
			message: expect.stringContaining('useRouter() found no client router'),
		});
	});
});
