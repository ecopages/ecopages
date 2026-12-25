import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { eco, type ComponentIsland, type EcoComponent } from '@ecopages/core';
import { createTestAppConfig } from '@ecopages/testing';
import type { ReactNode } from 'react';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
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
	vi.spyOn(renderer.pageModuleService, 'shouldHydratePage').mockReturnValue(hydrates);
	vi.spyOn(renderer.hydrationAssetService, 'resolveIslandModuleUrl').mockResolvedValue('/island.js');
	return renderer;
}

const identity = (name: string) => ({
	id: name,
	file: path.join(appConfig.rootDir, `app/${name}.tsx`),
	integration: 'react',
});

type IslandProps = { label?: unknown; children?: ReactNode };

function createIsland(island: ComponentIsland, name = 'like', render = () => <button>like</button>) {
	return eco.component<IslandProps, ReactNode>({ identity: identity(name), island, render });
}

/** The HTML of a component that renders `node` and declares `components`. */
async function renderAround(node: () => ReactNode, components: EcoComponent[], hydrates?: boolean): Promise<string> {
	const component = eco.component<object, ReactNode>({
		identity: identity('page'),
		dependencies: { components },
		render: () => <main>{node()}</main>,
	});
	const { html } = await createRenderer(hydrates).renderComponentWithForeignChildren({ component, props: {} });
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

	it('names the module of one with a trigger where nothing loads it', async () => {
		const Like = createIsland({ 'on:visible': '200px' });

		const html = await renderAround(() => <Like />, [Like]);

		expect(html).toContain('data-eco-late-island-module="/island.js"');
		expect(html).toContain('data-eco-late-island-trigger="{&quot;on:visible&quot;:&quot;200px&quot;}"');
		expect(html).not.toContain('data-eco-island-module');
	});

	it('is part of a tree that hydrates', async () => {
		const Like = createIsland(true);

		expect(await renderAround(() => <Like />, [Like], true)).toBe('<main><button>like</button></main>');
	});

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

	it('says in development, once, that a trigger does nothing where the tree hydrates', async () => {
		vi.stubEnv('NODE_ENV', 'development');
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		const Like = createIsland({ 'on:idle': true }, 'warned');

		await renderAround(() => [<Like key="a" />, <Like key="b" />], [Like], true);

		expect(warn).toHaveBeenCalledTimes(1);
		expect(warn.mock.calls[0]!.join(' ')).toMatch(/\/app\/warned\.tsx has island: .*on a page that hydrates/);
		vi.unstubAllEnvs();
	});

	it.each([{}, { 'on:hover': true }, { 'on:interaction': '' }, { 'on:idle': true, 'on:visible': true }, false])(
		'refuses the option %o',
		(island) => {
			expect(() => createIsland(island as ComponentIsland)).toThrow(/\/app\/like\.tsx has island: .*Use one of/);
		},
	);
});
