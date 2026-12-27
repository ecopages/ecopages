import { describe, expect, it, vi } from 'vitest';
import { DEV_TRANSFORM_URL_PREFIX } from '../hmr-asset-paths.ts';
import { applyModuleUpdate } from './module-update.ts';

/** A page that finished loading and whose failed updates are not outdated. */
const loadedPage = {
	findCurrentUrl: async () => undefined,
	isDocumentLoading: () => false,
	isFailedDocument: () => false,
	recordUpdate: () => undefined,
	recordUnhandledUpdate: () => undefined,
};

describe('applyModuleUpdate', () => {
	it('names the vendor graph version of the document on the URL a handler imports', async () => {
		const handler = vi.fn(async () => undefined);

		await applyModuleUpdate(
			`${DEV_TRANSFORM_URL_PREFIX}/pages/docs/index.js`,
			{
				...loadedPage,
				getHandlers: () => [handler],
				reloadCurrentPage: vi.fn(async () => true),
				importModule: vi.fn(async () => ({})),
				waitForSettled: async () => undefined,
				reloadPage: vi.fn(async () => undefined),
				graphVersion: 'p.2',
			},
			{ moduleUrl: `${DEV_TRANSFORM_URL_PREFIX}/pages/docs/index.js?v=14`, timestamp: 99 },
		);

		expect(handler).toHaveBeenCalledWith(`${DEV_TRANSFORM_URL_PREFIX}/pages/docs/index.js?v=14&g=p.2`);
	});

	it('imports the URL the server issued, which the importers of the module name', async () => {
		const handler = vi.fn(async () => undefined);

		await applyModuleUpdate(
			`${DEV_TRANSFORM_URL_PREFIX}/shared.js?v=3`,
			{
				...loadedPage,
				getHandlers: () => [handler],
				reloadCurrentPage: vi.fn(async () => true),
				importModule: vi.fn(async () => ({})),
				waitForSettled: async () => undefined,
				reloadPage: vi.fn(async () => undefined),
			},
			{ moduleUrl: `${DEV_TRANSFORM_URL_PREFIX}/shared.js?v=14&eco-variant=react-boundary`, timestamp: 99 },
		);

		expect(handler).toHaveBeenCalledWith(`${DEV_TRANSFORM_URL_PREFIX}/shared.js?v=14&eco-variant=react-boundary`);
	});

	it('invokes registered handlers for dev transform modules', async () => {
		const handler = vi.fn(async () => undefined);
		const reloadCurrentPage = vi.fn(async () => true);
		const importModule = vi.fn(async () => ({}));
		const reloadPage = vi.fn(async () => undefined);

		await applyModuleUpdate(
			`${DEV_TRANSFORM_URL_PREFIX}/pages/docs/index.js`,
			{
				...loadedPage,
				getHandlers: (modulePath) =>
					modulePath === `${DEV_TRANSFORM_URL_PREFIX}/pages/docs/index.js` ? [handler] : [],
				reloadCurrentPage,
				importModule,
				waitForSettled: async () => undefined,
				reloadPage,
			},
			{ timestamp: 99 },
		);

		expect(handler).toHaveBeenCalledWith(`${DEV_TRANSFORM_URL_PREFIX}/pages/docs/index.js?t=99`);
		expect(reloadCurrentPage).not.toHaveBeenCalled();
		expect(importModule).not.toHaveBeenCalled();
		expect(reloadPage).not.toHaveBeenCalled();
	});

	it('runs every handler of the module with one URL', async () => {
		const calls: string[] = [];
		const reloadPage = vi.fn(async () => undefined);

		await applyModuleUpdate(
			`${DEV_TRANSFORM_URL_PREFIX}/components/counter.js?v=1`,
			{
				...loadedPage,
				getHandlers: () => [
					(url) => void calls.push(`first ${url}`),
					(url) => void calls.push(`second ${url}`),
				],
				reloadCurrentPage: async () => true,
				importModule: async () => ({}),
				waitForSettled: async () => undefined,
				reloadPage,
			},
			{ timestamp: 7 },
		);

		expect(calls).toEqual([
			`first ${DEV_TRANSFORM_URL_PREFIX}/components/counter.js?t=7`,
			`second ${DEV_TRANSFORM_URL_PREFIX}/components/counter.js?t=7`,
		]);
		expect(reloadPage).not.toHaveBeenCalled();
	});

	it('applies the update when one handler of the module applies it and another declines it', async () => {
		const applyFallback = vi.fn(async () => undefined);
		const reloadPage = vi.fn(async () => undefined);

		await applyModuleUpdate(
			`${DEV_TRANSFORM_URL_PREFIX}/components/counter.js`,
			{
				...loadedPage,
				getHandlers: () => [() => false, () => undefined],
				reloadCurrentPage: async () => true,
				importModule: async () => ({}),
				waitForSettled: async () => undefined,
				reloadPage,
			},
			{ timestamp: 1 },
			applyFallback,
		);

		expect(applyFallback).not.toHaveBeenCalled();
		expect(reloadPage).not.toHaveBeenCalled();
	});

	it.each([
		{ name: 'the only answer', others: [] },
		{ name: 'beside a handler that declines', others: [false as const] },
	])('applies the fallback too when a handler takes part of the update, $name', async ({ others }) => {
		const applyFallback = vi.fn(async () => undefined);
		const reloadPage = vi.fn(async () => undefined);
		const context = {
			...loadedPage,
			getHandlers: () => [...others, 'partial' as const].map((result) => () => result),
			reloadCurrentPage: async () => true,
			importModule: async () => ({}),
			waitForSettled: async () => undefined,
			reloadPage,
		};
		const module = `${DEV_TRANSFORM_URL_PREFIX}/components/counter.js`;

		await applyModuleUpdate(module, context, { timestamp: 1 }, applyFallback);
		expect(applyFallback).toHaveBeenCalledOnce();

		await applyModuleUpdate(module, context, { timestamp: 2 });
		expect(reloadPage).not.toHaveBeenCalled();
	});

	it('leaves the fallback out when another handler applies what one takes part of', async () => {
		const applyFallback = vi.fn(async () => undefined);

		await applyModuleUpdate(
			`${DEV_TRANSFORM_URL_PREFIX}/components/counter.js`,
			{
				...loadedPage,
				getHandlers: () => [() => true, () => 'partial'],
				reloadCurrentPage: async () => true,
				importModule: async () => ({}),
				waitForSettled: async () => undefined,
				reloadPage: async () => undefined,
			},
			{ timestamp: 1 },
			applyFallback,
		);

		expect(applyFallback).not.toHaveBeenCalled();
	});

	it('applies the fallback when every handler of the module declines the update', async () => {
		const applyFallback = vi.fn(async () => undefined);
		const reloadPage = vi.fn(async () => undefined);

		await applyModuleUpdate(
			`${DEV_TRANSFORM_URL_PREFIX}/components/counter.js`,
			{
				...loadedPage,
				getHandlers: () => [async () => false],
				reloadCurrentPage: async () => true,
				importModule: async () => ({}),
				waitForSettled: async () => undefined,
				reloadPage,
			},
			{ timestamp: 1 },
			applyFallback,
		);

		expect(applyFallback).toHaveBeenCalledTimes(1);
		expect(reloadPage).not.toHaveBeenCalled();
	});

	it('reloads the page when every handler of a module the page shows declines an update without a fallback', async () => {
		const reloadPage = vi.fn(async () => undefined);
		const importModule = vi.fn(async () => ({}));

		await applyModuleUpdate(`${DEV_TRANSFORM_URL_PREFIX}/components/counter.js`, {
			...loadedPage,
			getHandlers: () => [() => false],
			getActivePageModule: () => `${DEV_TRANSFORM_URL_PREFIX}/pages/index.js`,
			reloadCurrentPage: async () => true,
			importModule,
			waitForSettled: async () => undefined,
			reloadPage,
		});

		expect(reloadPage).toHaveBeenCalledTimes(1);
		expect(importModule).not.toHaveBeenCalled();
	});

	it('reloads the page when every handler of a module outside the dev transform declines without a fallback', async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		const reloadPage = vi.fn(async () => undefined);

		await applyModuleUpdate('/assets/widget.js', {
			...loadedPage,
			getHandlers: () => [() => false],
			reloadCurrentPage: async () => true,
			importModule: async () => ({}),
			waitForSettled: async () => undefined,
			reloadPage,
		});

		expect(reloadPage).toHaveBeenCalledTimes(1);
	});

	it('applies the fallback instead of importing a module that has no handler', async () => {
		const applyFallback = vi.fn(async () => undefined);
		const importModule = vi.fn(async () => ({}));

		await applyModuleUpdate(
			`${DEV_TRANSFORM_URL_PREFIX}/components/counter.js`,
			{
				...loadedPage,
				getHandlers: () => [],
				reloadCurrentPage: async () => true,
				importModule,
				waitForSettled: async () => undefined,
				reloadPage: async () => undefined,
			},
			{ timestamp: 1 },
			applyFallback,
		);

		expect(applyFallback).toHaveBeenCalledTimes(1);
		expect(importModule).not.toHaveBeenCalled();
	});

	it('re-imports dev transform modules that are not the active page', async () => {
		const reloadCurrentPage = vi.fn(async () => true);
		const importModule = vi.fn(async () => ({}));
		const reloadPage = vi.fn(async () => undefined);

		await applyModuleUpdate(`${DEV_TRANSFORM_URL_PREFIX}/layouts/base-layout/base-layout.script.js`, {
			...loadedPage,
			getHandlers: () => [],
			getActivePageModule: () => `${DEV_TRANSFORM_URL_PREFIX}/pages/script-hmr.js`,
			reloadCurrentPage,
			importModule,
			waitForSettled: async () => undefined,
			reloadPage,
		});

		expect(importModule).toHaveBeenCalledWith(
			expect.stringContaining(`${DEV_TRANSFORM_URL_PREFIX}/layouts/base-layout/base-layout.script.js?t=`),
		);
		expect(reloadCurrentPage).not.toHaveBeenCalled();
		expect(reloadPage).not.toHaveBeenCalled();
	});

	it('reloads through the navigation runtime when a dev transform handler is missing', async () => {
		const reloadCurrentPage = vi.fn(async () => true);
		const importModule = vi.fn(async () => ({}));
		const reloadPage = vi.fn(async () => undefined);
		const pageModule = `${DEV_TRANSFORM_URL_PREFIX}/pages/docs/index.js`;

		await applyModuleUpdate(pageModule, {
			...loadedPage,
			getHandlers: () => [],
			getActivePageModule: () => pageModule,
			reloadCurrentPage,
			importModule,
			waitForSettled: async () => undefined,
			reloadPage,
		});

		expect(importModule).not.toHaveBeenCalled();
		expect(reloadCurrentPage).toHaveBeenCalledWith({ clearCache: false });
	});

	it('reloads the page when the import of an update fails, such as one of a name its module no longer exports', async () => {
		const reloadPage = vi.fn(async () => undefined);
		vi.spyOn(console, 'error').mockImplementationOnce(() => undefined);

		await applyModuleUpdate(
			`${DEV_TRANSFORM_URL_PREFIX}/components/clicker.js`,
			{
				...loadedPage,
				getHandlers: () => [
					async () => {
						throw new SyntaxError("The requested module does not provide an export named 'count'");
					},
				],
				reloadCurrentPage: vi.fn(async () => true),
				importModule: vi.fn(async () => ({})),
				waitForSettled: async () => undefined,
				reloadPage,
			},
			{ moduleUrl: `${DEV_TRANSFORM_URL_PREFIX}/components/clicker.js?v=8` },
		);

		expect(reloadPage).toHaveBeenCalledTimes(1);
	});

	it('applies the version the module has now when the server refuses the one the update names', async () => {
		const reloadPage = vi.fn(async () => undefined);
		const path = `${DEV_TRANSFORM_URL_PREFIX}/components/clicker.js`;
		const handler = vi.fn(async (url: string) => {
			if (url !== `${path}?v=9`) throw new TypeError('Failed to fetch dynamically imported module');
		});

		await applyModuleUpdate(
			path,
			{
				...loadedPage,
				findCurrentUrl: async () => `${path}?v=9`,
				getHandlers: () => [handler],
				reloadCurrentPage: vi.fn(async () => true),
				importModule: vi.fn(async () => ({})),
				waitForSettled: async () => undefined,
				reloadPage,
			},
			{ moduleUrl: `${path}?v=8` },
		);

		expect(handler.mock.calls).toEqual([[`${path}?v=8`], [`${path}?v=9`]]);
		expect(reloadPage).not.toHaveBeenCalled();
	});

	it('reloads the page for a module without a handler while the document loads', async () => {
		const reloadPage = vi.fn(async () => undefined);

		await applyModuleUpdate(`${DEV_TRANSFORM_URL_PREFIX}/components/clicker.js`, {
			...loadedPage,
			isDocumentLoading: () => true,
			getHandlers: () => [],
			reloadCurrentPage: vi.fn(async () => true),
			importModule: vi.fn(async () => ({})),
			waitForSettled: async () => undefined,
			reloadPage,
		});

		expect(reloadPage).toHaveBeenCalledTimes(1);
	});

	it('reloads an error page for a module it does not show, which may be the one the request failed on', async () => {
		const reloadPage = vi.fn(async () => undefined);
		const importModule = vi.fn(async () => ({}));

		await applyModuleUpdate(`${DEV_TRANSFORM_URL_PREFIX}/pages/broken.js`, {
			...loadedPage,
			isFailedDocument: () => true,
			getHandlers: () => [],
			reloadCurrentPage: vi.fn(async () => true),
			importModule,
			waitForSettled: async () => undefined,
			reloadPage,
		});

		expect(reloadPage).toHaveBeenCalledTimes(1);
		expect(importModule).not.toHaveBeenCalled();
	});

	it.each([
		{ name: 'imports the module', loading: false, applyFallback: undefined },
		{ name: 'reloads while the document loads', loading: true, applyFallback: undefined },
		{ name: 'applies the fallback', loading: false, applyFallback: async () => undefined },
	])('records an update no handler took when it $name', async ({ loading, applyFallback }) => {
		const recordUnhandledUpdate = vi.fn();
		const url = `${DEV_TRANSFORM_URL_PREFIX}/components/clicker.js?v=8`;

		await applyModuleUpdate(
			url,
			{
				...loadedPage,
				isDocumentLoading: () => loading,
				recordUnhandledUpdate,
				getHandlers: () => [],
				reloadCurrentPage: vi.fn(async () => true),
				importModule: vi.fn(async () => ({})),
				waitForSettled: async () => undefined,
				reloadPage: async () => undefined,
			},
			{ moduleUrl: url },
			applyFallback,
		);

		expect(recordUnhandledUpdate).toHaveBeenCalledWith(url);
	});

	it('warns and reloads the page when a module update has no handler and is not dev-transform', async () => {
		const reloadCurrentPage = vi.fn(async () => true);
		const importModule = vi.fn(async () => ({}));
		const reloadPage = vi.fn(async () => undefined);
		const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

		await applyModuleUpdate('/assets/built/components/counter.js', {
			...loadedPage,
			getHandlers: () => [],
			reloadCurrentPage,
			importModule,
			waitForSettled: async () => undefined,
			reloadPage,
		});

		expect(importModule).not.toHaveBeenCalled();
		expect(reloadCurrentPage).not.toHaveBeenCalled();
		expect(reloadPage).toHaveBeenCalledTimes(1);
		expect(warnSpy).toHaveBeenCalledWith(
			'[ecopages] No HMR handler for module update: /assets/built/components/counter.js',
		);
	});

	it('reloads the page and logs when a registered handler throws', async () => {
		const pageModule = `${DEV_TRANSFORM_URL_PREFIX}/components/counter.js`;
		const reloadPage = vi.fn(async () => undefined);
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

		await applyModuleUpdate(pageModule, {
			...loadedPage,
			getHandlers: () => [
				async () => {
					throw new Error('evaluation failed');
				},
			],
			reloadCurrentPage: async () => true,
			importModule: async () => ({}),
			waitForSettled: async () => undefined,
			reloadPage,
		});

		expect(errorSpy).toHaveBeenCalled();
		expect(reloadPage).toHaveBeenCalledTimes(1);
	});

	it('reloads the page when re-importing a dev transform module throws', async () => {
		const reloadPage = vi.fn(async () => undefined);
		vi.spyOn(console, 'error').mockImplementation(() => undefined);

		await applyModuleUpdate(`${DEV_TRANSFORM_URL_PREFIX}/components/counter.js`, {
			...loadedPage,
			getHandlers: () => [],
			reloadCurrentPage: async () => true,
			importModule: async () => {
				throw new Error('evaluation failed');
			},
			waitForSettled: async () => undefined,
			reloadPage,
		});

		expect(reloadPage).toHaveBeenCalledTimes(1);
	});

	it('reloads the page when no navigation owner reloads the active page module', async () => {
		const pageModule = `${DEV_TRANSFORM_URL_PREFIX}/pages/docs/index.js`;
		const reloadPage = vi.fn(async () => undefined);

		await applyModuleUpdate(pageModule, {
			...loadedPage,
			getHandlers: () => [],
			getActivePageModule: () => pageModule,
			reloadCurrentPage: async () => false,
			importModule: async () => ({}),
			waitForSettled: async () => undefined,
			reloadPage,
		});

		expect(reloadPage).toHaveBeenCalledTimes(1);
	});
});
