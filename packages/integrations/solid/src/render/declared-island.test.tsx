import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import { eco, type ComponentIsland, type EcoComponent } from '@ecopages/core';
import type { ComponentRenderInput, PageClientPlan } from '@ecopages/core/integration';
import { requireAppRuntime } from '@ecopages/core/integration';
import { path } from '@ecopages/file-system/path';
import {
	type AnyIntegrationPlugin,
	createDeferredIntegrationPlugin,
	createStringMarkupIntegration,
	createTestAppConfig,
} from '@ecopages/testing';
import type { JSX } from '@solidjs/web';
import { createMemo, lazy, Loading } from 'solid-js';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { EcoEmbed } from '../eco-embed.ts';
import { solidPlugin } from '../solid.plugin.ts';
import { SolidRenderer } from './solid-renderer.ts';

const rootDir = path.fromNative(mkdtempSync(path.join(os.tmpdir(), 'solid-declared-island-')));

afterAll(() => rmSync(rootDir, { recursive: true, force: true }));

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
});

const identity = (name: string, integration = 'solid') => ({
	id: name,
	file: `${rootDir}/src/${name}.tsx`,
	integration,
});

type IslandProps = { label?: unknown; children?: JSX.Element };

const createIsland = (island: ComponentIsland, name = 'like', render = (): JSX.Element => <button>like</button>) =>
	eco.component<IslandProps, JSX.Element>({ identity: identity(name), integration: 'solid', island, render });

const Box = eco.component<{ children?: unknown }, string>({
	identity: identity('box', 'deferred'),
	integration: 'deferred',
	render: () => '',
});

async function createRenderer({
	hydratePages = true,
	integrations,
}: { hydratePages?: boolean; integrations?: AnyIntegrationPlugin[] } = {}) {
	const deferred = createDeferredIntegrationPlugin({
		renderComponent: async ({ children }: ComponentRenderInput) => ({
			html: `<div>${children ?? ''}</div>`,
			integrationName: 'deferred',
		}),
	});
	const appConfig = await createTestAppConfig({ rootDir, integrations: integrations ?? [deferred] });
	vi.spyOn(requireAppRuntime(appConfig).processedAssets, 'lookupEntrySource').mockImplementation(
		(key) => ({ srcUrl: `/${key}.js` }) as never,
	);
	vi.spyOn(requireAppRuntime(appConfig).processedAssets, 'lookupBrowserImport').mockReturnValue({
		url: '/assets/panel.js',
		imports: [],
	});
	return new SolidRenderer(
		{
			appConfig,
			assetResolver: { processDependencies: async () => [] } as never,
			resolvedIntegrationDependencies: [],
		},
		{ hydratePages },
	);
}

type Around = { part?: ComponentRenderInput['documentPart']; hydratePages?: boolean };

/** The HTML of a component that renders `view` and declares `components`. */
async function renderAround(
	view: () => JSX.Element,
	components: unknown[],
	{ part = 'layout', hydratePages }: Around = {},
): Promise<string> {
	const component = eco.component<object, JSX.Element>({
		identity: identity('around'),
		integration: 'solid',
		dependencies: { components: components as EcoComponent[] },
		render: () => <main>{view()}</main>,
	}) as unknown as EcoComponent;
	const renderer = await createRenderer({ hydratePages });
	const hydrates = hydratePages !== false && part !== 'html';
	const { html } = await renderer.renderComponentWithForeignChildren({
		component,
		props: {},
		documentPart: part,
		hydrates,
	});
	return html;
}

const countRoots = (html: string) => html.match(/<eco-solid-root/g)?.length ?? 0;

describe('eco.component({ island }) in Solid', () => {
	it('is an Island Host when `modulepreload` links follow its root', async () => {
		const Panel = () => <p>panel</p>;
		const LazyPanel = lazy(async () => ({ default: Panel }), undefined, 'like.tsx?import=./panel');
		const Like = createIsland(true, 'like', () => (
			<Loading>
				<LazyPanel />
			</Loading>
		));

		const html = await renderAround(() => <Like label="a" />, [Like], { part: 'layout' });

		expect(html).toContain('rel="modulepreload"');
		expect(html).toMatch(/<eco-solid-root[^>]* data-eco-island=""/);
	});

	it.each<[string, Around]>([
		['a Layout of a Page of another Integration', { part: 'layout' }],
		['the Html template', { part: 'html' }],
		['a Page that does not hydrate', { part: 'page', hydratePages: false }],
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

	it('hydrates a non-island Solid Component another Integration renders, on a Page and inside a partial', async () => {
		const Counter = eco.component<object, JSX.Element>({
			identity: identity('counter'),
			integration: 'solid',
			render: () => <button>0</button>,
		});
		const Panel = eco.component<object, string>({
			identity: identity('panel', 'string'),
			integration: 'string',
			dependencies: { components: [Counter as unknown as EcoComponent] },
			render: () => `<div>${(Counter as unknown as (props: object) => string)({})}</div>`,
		}) as unknown as EcoComponent<object>;
		const renderer = await createRenderer({ integrations: [solidPlugin(), createStringMarkupIntegration()] });

		const page = await renderer.renderComponentWithForeignChildren({
			component: Panel as unknown as EcoComponent,
			props: {},
			documentPart: 'page',
			hydrates: true,
		});
		const partial = await renderer.renderExplicitPartial(Panel, {}, {});

		expect(page.html).toMatch(/<div><eco-solid-root[^>]* data-eco-root-component="counter"/);
		expect(partial.html).toMatch(/<div><eco-solid-root[^>]* data-eco-root-component="counter"/);
	});

	it('keeps a declared island a root of its own inside a partial root that is static', async () => {
		const Like = createIsland(true);
		const Card = eco.component<object, JSX.Element>({
			identity: identity('card'),
			integration: 'solid',
			dependencies: { components: [Like as unknown as EcoComponent] },
			render: () => (
				<main>
					<Like />
				</main>
			),
		});
		const renderer = await createRenderer();

		const { html } = await renderer.renderExplicitPartial(Card as unknown as EcoComponent<object>, {}, {});

		expect(countRoots(html)).toBe(1);
		expect(html).toMatch(/<main[^>]*><eco-solid-root[^>]* data-eco-root-component="like"/);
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
		['a function', (Like) => <Like label={() => 1} />, '/src/like.tsx got a function as props.label'],
		['a nested date', (Like) => <Like label={{ at: new Date(0) }} />, 'got a Date as props.label.at'],
		['children', (Like) => <Like>text</Like>, '/src/like.tsx got children'],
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

	it('creates the JSX in a prop once where it renders in place', async () => {
		const create = vi.fn((): JSX.Element => <b>label</b>);
		const Label = () => create();
		const Like = eco.component<{ label: JSX.Element }, JSX.Element>({
			identity: identity('like'),
			integration: 'solid',
			island: true,
			render: (props) => <p>{props.label}</p>,
		});

		const html = await renderAround(() => <Like label={<Label />} />, [Like], { part: 'page' });

		expect(html).toContain('label</b>');
		expect(create).toHaveBeenCalledTimes(1);
	});

	it.each<[string, ComponentIsland, string]>([
		['the option', true, 'load'],
		['a trigger', { 'on:idle': true }, 'idle'],
	])('says in development, once, that %s does nothing on a Page that hydrates', async (_name, island, file) => {
		vi.stubEnv('NODE_ENV', 'development');
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		const Like = createIsland(island, file);

		await renderAround(() => [<Like />, <Like />], [Like], { part: 'page' });

		expect(warn).toHaveBeenCalledTimes(1);
		const message = warn.mock.calls[0]!.join(' ');
		expect(message).toContain(
			`${rootDir}/src/${file}.tsx has island: ${JSON.stringify(island)}, which does nothing`,
		);
		expect(message).toMatch(/Set `solidPlugin\(\{ hydratePages: false \}\)` to hydrate only islands\.$/);
	});

	it('says that a trigger does nothing inside another island, and nothing about an island without one', async () => {
		vi.stubEnv('NODE_ENV', 'development');
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		const Direct = createIsland(true, 'direct');
		const Waits = createIsland({ 'on:idle': true }, 'waits');
		const Outer = createIsland(true, 'outer', () => (
			<p>
				<Direct />
				<Waits />
			</p>
		));

		await renderAround(() => <Outer />, [Outer, Direct, Waits]);

		expect(warn).toHaveBeenCalledTimes(1);
		expect(warn.mock.calls[0]!.join(' ')).toMatch(/waits\.tsx has island: .*inside another island/);
	});

	it('throws an error naming the component file when a declared island has no built browser module in production', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const Like = createIsland(true, 'missing-island');
		const appConfig = await createTestAppConfig({ rootDir });
		const renderer = new SolidRenderer({
			appConfig,
			assetResolver: { processDependencies: async () => [] } as never,
			resolvedIntegrationDependencies: [],
		});

		await expect(
			renderer.renderComponentWithForeignChildren({
				component: Like as unknown as EcoComponent,
				props: {},
				hydrates: true,
				integrationContext: { componentInstanceId: 'n_1' },
			}),
		).rejects.toThrow(/missing-island\.tsx.*browser module/i);
	});
});

describe('the assets of declared islands', () => {
	async function collect(island: ComponentIsland): Promise<unknown[]> {
		const component = createIsland(island);
		const plan = {
			islandEntries: [{ component, file: `${rootDir}/src/like.tsx`, integrationName: 'solid', declared: true }],
		};
		const renderer = await createRenderer();
		const entries = await renderer['integrationHooks'].collectAppBrowserClientBuildEntries!(
			plan as unknown as PageClientPlan,
		);
		return entries.map(({ dependency }) => ('importPath' in dependency ? dependency.importPath : 'module'));
	}

	it('are the late bootstrap first, and the one that needs Solid for an island that does not wait', async () => {
		expect(await collect(true)).toEqual(['@ecopages/solid/late-bootstrap', '@ecopages/solid/bootstrap', 'module']);
		expect(await collect({ 'on:visible': true })).toEqual(['@ecopages/solid/late-bootstrap', 'module']);
	});
});
