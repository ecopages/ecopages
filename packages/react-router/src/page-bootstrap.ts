/**
 * The static bootstrap of a React Page that the EcoPages router navigates.
 *
 * @remarks
 * The adapter returned by `ecoRouter()` names this module, so every Page loads it. It imports the Page module the
 * page data names and hydrates it inside `EcoRouter`, which reads its options from the data's `router` field. It
 * records the server head before React renders (`recordServerHead`), so a navigation keeps the head elements the
 * Page inserts at runtime.
 */
import { createElement, type ComponentType } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { bootPage } from '@ecopages/react/page-hydration';
import { ensurePageConfigLayouts, recordServerHead } from '@ecopages/core/client';
import { EcoRouter, PageContent } from './router.ts';
import type { EcoRouterOptions } from './types.ts';

type RouterPage = { config?: { layouts?: readonly unknown[] } };

recordServerHead();

bootPage<EcoRouterOptions>({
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
