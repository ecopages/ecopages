/**
 * The static bootstrap of a React Page that the EcoPages router navigates.
 *
 * @remarks
 * The adapter returned by `ecoRouter()` names this module, so every Page loads it. It imports the Page module the
 * page data names and hydrates it inside `EcoRouter`, which reads its options from the data's `router` field.
 */
import { createElement, type ComponentType } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { bootPage } from '@ecopages/react/page-hydration';
import { ensurePageConfigLayouts } from '@ecopages/core/client';
import { EcoRouter, PageContent, type EcoRouterProps } from './router.ts';
import type { EcoRouterOptions } from './types.ts';

type RouterPage = { config?: { layouts?: readonly unknown[] } };

bootPage({
	runtime: { hydrateRoot, createElement } as Parameters<typeof bootPage>[0]['runtime'],
	hasRouter: true,
	normalizePageConfig: ensurePageConfigLayouts as (config: unknown) => void,
	getLayouts: (Page) => (Page as RouterPage).config?.layouts ?? [],
	createTree: (Page, props, tiers, data) =>
		createElement(
			EcoRouter,
			{
				page: Page as ComponentType<unknown>,
				pageProps: props,
				options: data.router as EcoRouterOptions | undefined,
				tierProps: tiers,
			} as EcoRouterProps,
			createElement(PageContent),
		),
});
