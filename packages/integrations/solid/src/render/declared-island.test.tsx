import { eco, type ComponentIsland, type EcoComponent } from '@ecopages/core';
import type { ComponentRenderInput, PageClientPlan } from '@ecopages/core/integration';
import { requireAppRuntime } from '@ecopages/core/integration';
import { createDeferredIntegrationPlugin, createTestAppConfig } from '@ecopages/testing';
import type { JSX } from '@solidjs/web';
import { createMemo, Loading } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { appLogger } from '../../../../core/src/global/app-logger.ts';
import { EcoEmbed } from '../eco-embed.ts';
import { SolidRenderer } from './solid-renderer.ts';

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
});

const identity = (name: string, integration = 'solid') => ({ id: name, file: `/app/src/${name}.tsx`, integration });

type IslandProps = { label?: unknown; children?: JSX.Element };

const createIsland = (island: ComponentIsland, name = 'like', render = (): JSX.Element => <button>like</button>) =>
	eco.component<IslandProps, JSX.Element>({ identity: identity(name), integration: 'solid', island, render });

const Box = eco.component<{ children?: unknown }, string>({
	identity: identity('box', 'deferred'),
	integration: 'deferred',
	render: () => '',
});

async function createRenderer({ hydratesPages = true } = {}) {
	const deferred = createDeferredIntegrationPlugin({
		renderComponent: async ({ children }: ComponentRenderInput) => ({
			html: `<div>${children ?? ''}</div>`,
			canAttachAttributes: true,
			integrationName: 'deferred',
		}),
	});
	const appConfig = await createTestAppConfig({ rootDir: '/app', integrations: [deferred] });
	vi.spyOn(requireAppRuntime(appConfig).processedAssets, 'lookupEntrySource').mockImplementation(
		(key) => ({ srcUrl: `/${key}.js` }) as never,
	);
	return new SolidRenderer(
		{
			appConfig,
			assetResolver: { processDependencies: async () => [] } as never,
			resolvedIntegrationDependencies: [],
		},
		{ hydratesPages },
	);
}

type Around = { part?: ComponentRenderInput['documentPart']; hydratesPages?: boolean };

/** The HTML of a component that renders `view` and declares `components`. */
async function renderAround(
	view: () => JSX.Element,
	components: unknown[],
	{ part = 'layout', hydratesPages }: Around = {},
): Promise<string> {
	const component = eco.component<object, JSX.Element>({
		identity: identity('around'),
		integration: 'solid',
		dependencies: { components: components as EcoComponent[] },
		render: () => <main>{view()}</main>,
	}) as unknown as EcoComponent;
	const renderer = await createRenderer({ hydratesPages });
	const { html } = await renderer.renderComponentWithForeignChildren({ component, props: {}, documentPart: part });
	return html;
}

const countRoots = (html: string) => html.match(/<eco-solid-root/g)?.length ?? 0;

describe('eco.component({ island }) in Solid', () => {
	it.each<[string, Around]>([
		['a Layout of a Page of another Integration', { part: 'layout' }],
		['the Html template', { part: 'html' }],
		['a Page that does not hydrate', { part: 'page', hydratesPages: false }],
	])('is a root of its own in %s, and nothing around it is', async (_name, around) => {
		const Like = createIsland(true);

		const html = await renderAround(() => <Like label="a" />, [Like], around);

		expect(html).toMatch(
			/^<main><eco-solid-root[^>]* data-eco-island=""[^>]*><button _hk=[^>]*>like<\/button><\/eco-solid-root><\/main>$/,
		);
		expect(html).toContain('data-eco-root-module="/src/like.tsx.js"');
	});

	it('is part of a Page that hydrates, and of the island around it', async () => {
		const Inner = createIsland(true, 'inner');
		const Outer = createIsland(true, 'outer', () => (
			<p>
				<Inner />
			</p>
		));

		const inPage = await renderAround(() => <Inner />, [Inner], { part: 'page' });
		const inIsland = await renderAround(() => <Outer />, [Outer, Inner]);

		expect(countRoots(inPage)).toBe(1);
		expect(inPage).toContain('data-eco-root-kind="page"');
		expect(countRoots(inIsland)).toBe(1);
		expect(inIsland).toContain('data-eco-root-component="outer"');
	});

	it('is a root of its own in the children a Page that hydrates gives to another Integration', async () => {
		const Like = createIsland(true);

		const html = await renderAround(
			() => (
				<EcoEmbed component={Box} props={{}}>
					<Like />
				</EcoEmbed>
			),
			[Box, Like],
			{ part: 'page' },
		);

		expect(countRoots(html)).toBe(2);
		expect(html).toContain('data-eco-root-component="like"');
	});

	it('renders async content finished', async () => {
		const Slow = () => {
			const text = createMemo(async () => {
				await new Promise((resolve) => setTimeout(resolve, 5));
				return 'ready';
			});
			return <b>{text()}</b>;
		};
		const Like = createIsland(true, 'like', () => (
			<Loading fallback="waits">
				<Slow />
			</Loading>
		));

		expect(await renderAround(() => <Like />, [Like])).toContain('ready');
	});

	it.each<[string, (Like: ReturnType<typeof createIsland>) => JSX.Element, string]>([
		['a function', (Like) => <Like label={() => 1} />, '/app/src/like.tsx got a function as props.label'],
		['a nested date', (Like) => <Like label={{ at: new Date(0) }} />, 'got a Date as props.label.at'],
		['children', (Like) => <Like>text</Like>, '/app/src/like.tsx got children'],
	])('refuses %s in production too, with the file', async (_name, view, message) => {
		vi.stubEnv('NODE_ENV', 'production');
		const Like = createIsland(true);

		await expect(renderAround(() => view(Like), [Like])).rejects.toThrow(message);
	});

	it('takes any prop and children where it renders in place', async () => {
		const Like = eco.component<{ format: () => string; children?: JSX.Element }, JSX.Element>({
			identity: identity('like'),
			integration: 'solid',
			island: true,
			render: (props) => (
				<p>
					{props.format()} {props.children}
				</p>
			),
		});

		const html = await renderAround(() => <Like format={() => 'formatted'}>child</Like>, [Like], { part: 'page' });

		expect(html).toContain('formatted');
		expect(html).toContain('child');
	});

	it('says in development, once, that a trigger does nothing where the tree hydrates', async () => {
		vi.stubEnv('NODE_ENV', 'development');
		const warn = vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger);
		const Like = createIsland({ 'on:idle': true }, 'warned');

		await renderAround(() => [<Like />, <Like />], [Like], { part: 'page' });

		expect(warn).toHaveBeenCalledTimes(1);
		expect(warn).toHaveBeenCalledWith(
			expect.stringMatching(/\/app\/src\/warned\.tsx has island: .*on a page that hydrates/),
		);
	});
});

describe('the assets of declared islands', () => {
	const planOf = (component: unknown, options: { declared?: true; others?: string[] } = {}) =>
		({
			islandEntries: [
				{ component, file: '/app/src/like.tsx', integrationName: 'solid', declared: options.declared },
				...(options.others ?? []).map((integrationName) => ({
					component: Box,
					file: '/app/src/box.tsx',
					integrationName,
				})),
			],
			lazyClientEntries: [],
		}) as unknown as PageClientPlan;

	async function collect(plan: PageClientPlan, hydratesPages = true): Promise<unknown[]> {
		const renderer = await createRenderer({ hydratesPages });
		const entries = await renderer['integrationHooks'].collectAppBrowserClientBuildEntries!(plan);
		return entries.map(({ dependency }) => ('importPath' in dependency ? dependency.importPath : 'module'));
	}

	it.each([
		[{}, []],
		[{ others: ['kitajs'] }, ['@ecopages/solid/bootstrap', 'module']],
		[{ hydratesPages: false }, ['@ecopages/solid/bootstrap', 'module']],
	])('has none on a Page that hydrates it, unless its HTML may hold it: %o', async (options, expected) => {
		const plan = planOf(createIsland(true), { declared: true, ...options });

		expect(await collect(plan, (options as { hydratesPages?: boolean }).hydratesPages)).toEqual(expected);
	});

	it('links the bootstrap that loads no Solid for a trigger', async () => {
		expect(await collect(planOf(createIsland({ 'on:visible': true })))).toEqual([
			'@ecopages/solid/late-bootstrap',
			'module',
		]);
	});
});
