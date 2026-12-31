import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { eco, type ComponentIsland, type EcoComponent } from '@ecopages/core';
import { createTestAppConfig } from '@ecopages/testing';
import type { ReactNode } from 'react';
import { afterAll, afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { renderedPage } from '../render/rendered-page.ts';
import { ReactRenderer } from '../render/react-renderer.ts';

const distDir = path.fromNative(mkdtempSync(path.join(os.tmpdir(), 'declared-island-')));
const appConfig = await createTestAppConfig({ distDir });

afterAll(() => rmSync(distDir, { recursive: true, force: true }));
afterEach(() => vi.restoreAllMocks());

type RendererOptions = ConstructorParameters<typeof ReactRenderer>[0];

function createRenderer(hydrates = false): ReactRenderer {
	const renderer = new ReactRenderer({
		appConfig,
		assetResolver: { processDependencies: async () => [] } as unknown as RendererOptions['assetResolver'],
		resolvedIntegrationDependencies: [],
	});
	vi.spyOn(renderer, 'hydratePages', 'get').mockReturnValue(hydrates);
	vi.spyOn(renderer.hydrationAssetService, 'resolveIslandModuleUrl').mockResolvedValue('/island.js');
	return renderer;
}

const identity = (name: string) => ({
	id: name,
	file: path.join(appConfig.rootDir, `app/${name}.tsx`),
	integration: 'react',
});

const cyclic: { self?: unknown } = {};
cyclic.self = cyclic;

type IslandProps = { label?: unknown; children?: ReactNode };

function createIsland(island: ComponentIsland, name = 'like', render = () => <button>like</button>) {
	return eco.component<IslandProps, ReactNode>({ identity: identity(name), island, render });
}

/** The HTML of a component that renders `node` and declares `components`. */
async function renderAround(node: () => ReactNode, components: EcoComponent[], hydrates = false): Promise<string> {
	const component = eco.component<object, ReactNode>({
		identity: identity('page'),
		dependencies: { components },
		render: () => <main>{node()}</main>,
	});
	const renderer = createRenderer(hydrates);
	const { html } = await renderedPage.run({ hydrates, streams: false }, () =>
		renderer.renderComponentWithForeignChildren({ component, props: {} }),
	);
	return html;
}

describe('eco.component({ island })', () => {
	it('is a host of its own in a tree that does not hydrate', async () => {
		const Like = createIsland(true);

		const html = await renderAround(() => <Like label="a" />, [Like]);

		expect(html).toMatch(/^<main><eco-island[^>]* data-eco-island=""[^>]*><button>like<\/button><\/eco-island>/);
		expect(html).toContain('data-eco-island-module="/island.js"');
		expect(html).toContain('data-eco-component-ref="like"');
	});

	it.each(['development', 'production'])('keeps a non-island partial root static in %s', async (environment) => {
		vi.stubEnv('NODE_ENV', environment);
		onTestFinished(() => void vi.unstubAllEnvs());
		const Note = eco.component<object, ReactNode>({ identity: identity('note'), render: () => <p>note</p> });

		const { html } = await createRenderer().renderExplicitPartial(Note as EcoComponent<object>, {}, {});

		expect(html).toBe('<p>note</p>');
	});

	it('names the module of one with a trigger where nothing loads it', async () => {
		const Like = createIsland({ 'on:visible': '200px' });

		const html = await renderAround(() => <Like />, [Like]);

		expect(html).toContain('data-eco-late-island-module="/island.js"');
		expect(html).toContain('data-eco-late-island-trigger="{&quot;on:visible&quot;:&quot;200px&quot;}"');
		expect(html).not.toContain('data-eco-island-module');
	});

	it('is part of the Page around it only when that Page hydrates', async () => {
		const Like = createIsland(true);

		expect(await renderAround(() => <Like />, [Like], true)).toBe('<main><button>like</button></main>');
		expect(await renderAround(() => <Like />, [Like], false)).toContain('data-eco-island-module="/island.js"');
	});

	it('is a host of its own in a Layout of a Page of another Integration, also in an app whose React Pages hydrate', async () => {
		const Like = createIsland(true);
		const Layout = eco.component<{ children?: ReactNode }, ReactNode>({
			identity: identity('layout'),
			dependencies: { components: [Like] },
			render: ({ children }) => (
				<main>
					<Like />
					{children}
				</main>
			),
		});

		const { html } = await createRenderer(true).renderComponentWithForeignChildren({
			component: Layout,
			props: {},
			children: '<p>kita</p>',
			documentPart: 'layout',
		});

		expect(html).toContain('data-eco-island-module="/island.js"');
	});

	it('is a host of its own in the Html template, around a Page that hydrates too', async () => {
		const Like = createIsland(true);
		const Html = eco.component<{ children?: ReactNode }, ReactNode>({
			identity: identity('html'),
			dependencies: { components: [Like] },
			render: () => (
				<main>
					<Like />
				</main>
			),
		});

		const { html } = await renderedPage.run({ hydrates: true, streams: false }, () =>
			createRenderer(true).renderComponentWithForeignChildren({
				component: Html,
				props: {},
				documentPart: 'html',
			}),
		);

		expect(html).toContain('data-eco-island-module="/island.js"');
		expect(html).not.toContain('eco-foreign-subtree');
	});

	it.each([true, { 'on:visible': true }] as const)(
		'names both components when the one around it on a Page of another Integration returns a fragment (%o)',
		async (island) => {
			const Like = createIsland(island);
			const Card = eco.component<object, ReactNode>({
				identity: identity('card'),
				dependencies: { components: [Like] },
				render: () => (
					<>
						<p>text</p>
						<Like />
					</>
				),
			});

			await expect(
				createRenderer(true).renderComponentWithForeignChildren({
					component: Card,
					props: {},
					integrationContext: { componentInstanceId: 'n_1' },
				}),
			).rejects.toThrow(/card\.tsx renders the island in .*like\.tsx and does not return one root element.*Wrap/);
		},
	);

	it('is part of the island around it', async () => {
		const Inner = createIsland(true, 'inner', () => <i>inner</i>);
		const Outer = eco.component<object, ReactNode>({
			identity: identity('outer'),
			island: true,
			dependencies: { components: [Inner] },
			render: () => (
				<p>
					<Inner />
				</p>
			),
		});

		const html = await renderAround(() => <Outer />, [Outer]);

		expect(html.match(/data-eco-island=""/g)).toHaveLength(1);
		expect(html).toContain('<i>inner</i>');
	});

	it.each<[string, (Like: ReturnType<typeof createIsland>) => ReactNode, RegExp]>([
		['a function', (Like) => <Like label={() => 1} />, /\/app\/like\.tsx got a function as props\.label/],
		['a nested date', (Like) => <Like label={{ at: new Date(0) }} />, /got a Date as props\.label\.at/],
		['NaN', (Like) => <Like label={Number.NaN} />, /got NaN as props\.label/],
		['infinity', (Like) => <Like label={[1, Infinity]} />, /got Infinity as props\.label\.1/],
		['a gap in a list', (Like) => <Like label={[undefined, 1]} />, /got undefined in an array as props\.label\.0/],
		['a cycle', (Like) => <Like label={cyclic} />, /got an object that holds itself as props\.label\.self/],
		['an element', (Like) => <Like label={<b />} />, /got a React element as props\.label/],
		['children', (Like) => <Like>text</Like>, /\/app\/like\.tsx got children/],
	])('refuses %s, with the file and the fix', async (_name, node, message) => {
		const Like = createIsland(true);

		await expect(renderAround(() => node(Like), [Like])).rejects.toThrow(message);
	});

	it('refuses more than one root element', async () => {
		const Like = createIsland(true, 'like', () => (
			<>
				<i />
				<b />
			</>
		));

		await expect(renderAround(() => <Like />, [Like])).rejects.toThrow(/does not render one root element/);
	});

	it('A declared island with an inline script keeps its host', async () => {
		const Like = createIsland(true, 'like', () => (
			<div>
				<script dangerouslySetInnerHTML={{ __html: 'const s = "</div>"' }} />
				<span>x</span>
			</div>
		));

		const html = await renderAround(() => <Like />, [Like]);

		expect(html).toMatch(
			/<eco-island[^>]* data-eco-island=""[^>]*><div><script>const s = "<\/div>"<\/script><span>x<\/span><\/div><\/eco-island>/,
		);
	});

	it('says in development, once, that a trigger does nothing where the tree hydrates', async () => {
		vi.stubEnv('NODE_ENV', 'development');
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		const Like = createIsland({ 'on:idle': true }, 'warned');

		await renderAround(() => [<Like key="a" />, <Like key="b" />], [Like], true);

		expect(warn).toHaveBeenCalledTimes(1);
		expect(warn.mock.calls[0]!.join(' ')).toMatch(/\/app\/warned\.tsx has island: .*on a page that hydrates/);
		vi.unstubAllEnvs();
	});

	it('says in development, once, which prop of a component that is an island by its place does not reach the browser', async () => {
		vi.stubEnv('NODE_ENV', 'development');
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		onTestFinished(() => void vi.unstubAllEnvs());
		const Picker = eco.component<{ date: Date }, ReactNode>({
			identity: identity('picker'),
			render: ({ date }) => <b>{date.getTime()}</b>,
		});
		const renderInPlace = () =>
			createRenderer().renderComponentWithForeignChildren({
				component: Picker,
				props: { date: new Date(7) },
				integrationContext: { componentInstanceId: 'picker-1' },
			});

		expect((await renderInPlace()).html).toContain('<b>7</b>');
		await renderInPlace();

		expect(warn).toHaveBeenCalledTimes(1);
		expect(warn.mock.calls[0]!.join(' ')).toMatch(/\/app\/picker\.tsx got a Date as props\.date/);
	});

	it.each([{}, { 'on:hover': true }, { 'on:interaction': '' }, { 'on:idle': true, 'on:visible': true }, false])(
		'refuses the option %o',
		(island) => {
			expect(() => createIsland(island as ComponentIsland)).toThrow(/\/app\/like\.tsx has island: .*Use one of/);
		},
	);

	it('refuses an unknown event by its name', () => {
		expect(() => createIsland({ 'on:interaction': 'click, mouseentr' })).toThrow(
			/\/app\/like\.tsx waits for the unknown event "mouseentr" .*mouseenter/,
		);
		expect(() => createIsland({ 'on:interaction': 'click, focusin' })).not.toThrow();
	});

	it('has one trigger by its type', () => {
		// @ts-expect-error An island takes one trigger.
		const both: ComponentIsland = { 'on:idle': true, 'on:visible': true };
		expect(() => createIsland(both)).toThrow(/Use one of/);
	});

	it('throws an error naming the component file when a declared island has no built browser module in production', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		onTestFinished(() => void vi.unstubAllEnvs());
		const Like = createIsland(true, 'missing-island');
		const renderer = new ReactRenderer({
			appConfig,
			assetResolver: { processDependencies: async () => [] } as unknown as RendererOptions['assetResolver'],
			resolvedIntegrationDependencies: [],
		});

		await expect(
			renderer.renderComponentWithForeignChildren({
				component: Like,
				props: {},
				integrationContext: { componentInstanceId: 'n_1' },
			}),
		).rejects.toThrow(/missing-island\.tsx.*browser module/i);
	});
});
