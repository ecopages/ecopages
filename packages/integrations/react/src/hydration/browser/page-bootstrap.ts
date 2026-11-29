/**
 * The static bootstrap of a React Page without a router.
 *
 * @remarks
 * Core links it as a package script on every hydrating Page, so every Page loads this one module. It reads
 * `__ECO_PAGE_DATA__`, imports the Page module the data names and hydrates it. Its imports are static, so the
 * browser build and the development vendor graph see React and the lifecycle like any other import.
 */
import { hydrateRoot } from 'react-dom/client';
import { createElement } from 'react';
import { ensurePageConfigLayouts } from '@ecopages/core/client';
import { composeLayoutPageTree } from '../../render/layout-compose.ts';
import { bootPage } from './page-hydration.ts';

bootPage({
	runtime: { hydrateRoot, createElement } as Parameters<typeof bootPage>[0]['runtime'],
	normalizePageConfig: ensurePageConfigLayouts as (config: unknown) => void,
	createTree: (Page, props, tiers) =>
		composeLayoutPageTree(
			Page as Parameters<typeof composeLayoutPageTree>[0],
			props,
			tiers ? { tierProps: tiers } : undefined,
		),
});
