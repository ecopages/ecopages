/**
 * The static bootstrap of a React Page that the EcoPages router navigates.
 *
 * @remarks
 * With the client router on, every Page loads this module in place of `@ecopages/react/page-bootstrap`. It imports
 * the Page module the page data names and hydrates it inside `EcoRouter`, which reads its options from the data's
 * `router` field. It records the server head before React renders (`recordServerHead`), so a navigation keeps the head
 * elements the Page inserts at runtime.
 */
import { createElement, type ComponentType } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { bootPage } from '../hydration/browser/page-hydration.ts';
import { ensurePageConfigLayouts, recordServerHead } from '@ecopages/core/client';
import { EcoRouter, PageContent } from './router.ts';
import type { ClientRouterOptions } from '@ecopages/core/client';

type RouterPage = { config?: { layouts?: readonly unknown[] } };

recordServerHead();

bootPage<ClientRouterOptions>({
	runtime: { hydrateRoot },
	hasRouter: true,
	normalizePageConfig: ensurePageConfigLayouts as (config: unknown) => void,
	getLayouts: (Page) => (Page as RouterPage).config?.layouts ?? [],
	createTree: (Page, { props, tiers, router }) =>
		createElement(EcoRouter, {
			page: Page as ComponentType<unknown>,
			pageProps: props,
			options: router,
			tierProps: tiers,
			children: createElement(PageContent),
		}),
});
