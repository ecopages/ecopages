import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { eco, type EcoComponent, type EcoPageFile, type HtmlTemplateProps } from '@ecopages/core';
import type { AssetProcessingService } from '@ecopages/core/integration/build';
import { createTestAppConfig } from '@ecopages/testing';
import type { ComponentType, ReactNode } from 'react';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { kitajsPlugin } from '../../../kitajs/src/kitajs.plugin.ts';
import { KitaRenderer } from '../../../kitajs/src/kitajs-renderer.ts';
import { reactPlugin } from '../plugin/react.plugin.ts';
import { ReactRenderer } from '../render/react-renderer.ts';

const testDir = path.fromNative(mkdtempSync(path.join(os.tmpdir(), 'react-foreign-layout-')));
const FILE = path.join(testDir, 'src/pages/rows.kita.tsx');

for (const name of ['layout', 'counter', 'pass-through']) {
	fileSystem.write(path.join(testDir, `src/${name}.tsx`), 'export default () => null;');
}

afterAll(() => rmSync(testDir, { recursive: true, force: true }));

const identity = (name: string, integration: string) => ({
	id: name,
	file: path.join(testDir, `src/${name}.tsx`),
	integration,
});

const KitaRow = eco.component<object, string>({
	identity: identity('row.kita', 'kitajs'),
	integration: 'kitajs',
	render: () => '<tr><td>Row</td></tr>',
});

const Row = KitaRow as unknown as ComponentType;

const Table = () => (
	<table>
		<tbody>
			<Row />
		</tbody>
	</table>
);

const TableLayout = eco.layout<ReactNode>({
	identity: identity('layout', 'react'),
	integration: 'react',
	dependencies: { components: [KitaRow] },
	render: ({ children }) => (
		<main>
			<Table />
			{children as ReactNode}
		</main>
	),
});

const Counter = eco.component<object, ReactNode>({
	identity: identity('counter', 'react'),
	integration: 'react',
	dependencies: { scripts: ['./counter.script.ts'] },
	render: () => <button>0</button>,
});

const KitaWrapper = eco.component<object, string>({
	identity: identity('wrapper.kita', 'kitajs'),
	integration: 'kitajs',
	dependencies: { components: [Counter], scripts: ['./wrapper.script.ts'] },
	render: () => (Counter as unknown as (props: object) => string)({}),
});

const PassThroughWrapper = eco.component<{ children?: ReactNode }, ReactNode>({
	identity: identity('pass-through', 'react'),
	integration: 'react',
	dependencies: { scripts: ['./wrapper.script.ts'] },
	render: ({ children }) => children,
});

class TestKitaRenderer extends KitaRenderer {
	protected override async getHtmlTemplate() {
		return (({ children }: HtmlTemplateProps<string>) =>
			`<html><head></head><body>${children}</body></html>`) as unknown as EcoComponent<HtmlTemplateProps>;
	}
}

async function createOptions() {
	return {
		appConfig: await createTestAppConfig({ rootDir: testDir, integrations: [kitajsPlugin(), reactPlugin()] }),
		assetResolver: { processDependencies: vi.fn(async () => []) } as unknown as AssetProcessingService,
		resolvedIntegrationDependencies: [],
	};
}

describe('a React tree that no React root hydrates', () => {
	it.each([
		['finished', false],
		['streamed', true],
	])('A React Layout around a %s Kita Page keeps table DOM shape', async (_mode, stream) => {
		const Page = eco.page<object, string>({
			identity: identity('pages/rows.kita', 'kitajs'),
			integration: 'kitajs',
			cache: 'dynamic',
			stream,
			layout: TableLayout as never,
			render: () => '<p>kita</p>',
		});
		const renderer = new TestKitaRenderer(await createOptions());

		const { body } = await renderer.execute({
			file: FILE,
			pageModule: { default: Page } as unknown as EcoPageFile,
			request: new Request('http://localhost/rows'),
		});
		const html = await new Response(body as BodyInit).text();

		expect(body instanceof ReadableStream).toBe(stream);

		expect(html).toContain('<tbody><tr><td>Row</td></tr></tbody>');
		expect(html).toContain('<p>kita</p>');
		expect(html).not.toContain('eco-foreign-subtree');
	});

	it('A React partial view renders a Foreign Child without a boundary', async () => {
		const View = eco.component<object, ReactNode>({
			identity: identity('view', 'react'),
			integration: 'react',
			dependencies: { components: [KitaRow] },
			render: () => <Table />,
		});
		const renderer = new ReactRenderer(await createOptions());

		const response = await renderer.renderExplicitView(View, {}, { partial: true });
		const body = await response.text();

		expect(body).toContain('<table><tbody><tr><td>Row</td></tr></tbody></table>');
		expect(body).not.toContain('eco-foreign-subtree');
	});

	it('A React Island keeps its Island Host under a scripted Kita Component with no element of its own', async () => {
		const Wrapper = KitaWrapper as unknown as ComponentType;
		const View = eco.component<object, ReactNode>({
			identity: identity('wrapper-view', 'react'),
			integration: 'react',
			dependencies: { components: [KitaWrapper] },
			render: () => (
				<main>
					<Wrapper />
				</main>
			),
		});
		const renderer = new ReactRenderer(await createOptions());

		const response = await renderer.renderExplicitView(View, {}, { partial: true });
		const body = await response.text();

		expect(body).toContain('data-eco-island-integration="react"');
		expect(body).toMatch(/data-eco-component-id="[^"]+_n_1_n_1"/);
		expect(body).not.toContain('data-eco-island-integration="kitajs"');
	});

	it('A React Island keeps its Island Host as the children of a scripted Component that only returns them', async () => {
		const Wrapper = PassThroughWrapper as unknown as (props: { children: string }) => string;
		const Child = Counter as unknown as (props: object) => string;
		const View = eco.component<object, string>({
			identity: identity('pass-through-view.kita', 'kitajs'),
			integration: 'kitajs',
			dependencies: { components: [PassThroughWrapper, Counter] },
			render: () => `<main>${Wrapper({ children: Child({}) })}</main>`,
		});
		const renderer = new KitaRenderer(await createOptions());

		const response = await renderer.renderExplicitView(View, {}, { partial: true });
		const body = await response.text();

		expect(body).toMatch(/data-eco-component-id="eco-[^"_]+_n_1"/);
		expect(body).not.toContain('_n_2"');
	});
});
