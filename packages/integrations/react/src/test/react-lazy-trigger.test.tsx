import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { eco, type EcoComponent, type EcoPageFile, type HtmlTemplateProps } from '@ecopages/core';
import { AssetFactory, type AssetDefinition } from '@ecopages/core/integration';
import { createDeferredIntegrationPlugin, createTestAppConfig } from '@ecopages/testing';
import { memo, Suspense, use, useId, type ComponentType, type ReactNode } from 'react';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { setResolvedLazyTriggers } from '../../../../core/src/eco/component-internal-state.ts';
import { appLogger } from '../../../../core/src/global/app-logger.ts';
import { ReactRenderer } from '../render/react-renderer.ts';

const testDir = path.fromNative(mkdtempSync(path.join(os.tmpdir(), 'react-lazy-trigger-')));
const FILE = path.join(testDir, 'src/pages/report.tsx');

afterAll(() => rmSync(testDir, { recursive: true, force: true }));

const identity = (name: string, integration = 'react') => ({
	id: name,
	file: name === 'report' ? FILE : path.join(testDir, `src/${name}.tsx`),
	integration,
});

class TestReactRenderer extends ReactRenderer {
	htmlTemplate = (({ children }: HtmlTemplateProps<ReactNode>) => (
		<html>
			<head />
			<body>{children}</body>
		</html>
	)) as unknown as EcoComponent<HtmlTemplateProps>;

	protected override async getHtmlTemplate() {
		return this.htmlTemplate;
	}

	protected override async resolveDependencies() {
		return [];
	}
}

const Widget = eco.component<{ children?: ReactNode }, string>({
	identity: identity('widget', 'deferred'),
	integration: 'deferred',
	render: () => '',
}) as unknown as ComponentType<{ children?: ReactNode }>;

async function createRenderer({ hydrates = false, htmlTemplate }: RenderOptions = {}) {
	const renderer = new TestReactRenderer({
		appConfig: await createTestAppConfig({
			rootDir: testDir,
			integrations: [
				createDeferredIntegrationPlugin({
					renderComponent: async ({ children }) => ({
						html: `<b>${children ?? ''}</b>`,
						canAttachAttributes: true,
						integrationName: 'deferred',
					}),
				}),
			],
		}),
		assetResolver: {
			processDependencies: vi.fn(async (dependencies: AssetDefinition[]) =>
				dependencies.map((dependency) => ({ ...dependency, srcUrl: '/assets/page.js' })),
			),
		} as never,
		reactConfig: { forceBrowserGraph: hydrates },
	});
	if (htmlTemplate) renderer.htmlTemplate = htmlTemplate;
	vi.spyOn(renderer.hydrationAssetService, 'createPageBrowserGraphDependencies').mockResolvedValue([
		AssetFactory.createFileScript({ position: 'head', filepath: FILE, packageRole: 'page-module' }),
	]);
	return renderer;
}

async function render(Page: object, options?: RenderOptions) {
	const renderer = await createRenderer(options);
	const { body } = await renderer.execute({
		file: FILE,
		pageModule: { default: Page } as unknown as EcoPageFile,
		request: new Request('http://localhost/report'),
	});
	return new Response(body as BodyInit);
}

type RenderOptions = { hydrates?: boolean; htmlTemplate?: EcoComponent<HtmlTemplateProps> };

const renderBody = async (Page: object, options?: RenderOptions) =>
	/<body>(.*)<\/body>/s.exec(await (await render(Page, options)).text())?.[1];

/** Gives `component` the trigger a resolved lazy script has. */
function withTrigger<T>(component: T, triggerId: string): T {
	setResolvedLazyTriggers((component as EcoComponent).config!, [{ triggerId, rules: [] }]);
	return component;
}

const component = (name: string, content: (props: { children?: ReactNode }) => ReactNode) =>
	eco.component<{ children?: ReactNode }, ReactNode>({
		identity: identity(name),
		integration: 'react',
		dependencies: { components: [Widget as never] },
		render: content,
	}) as unknown as ComponentType<{ children?: ReactNode }>;

const layout = (render: (props: { children?: ReactNode }) => ReactNode) =>
	eco.layout<ReactNode>({ identity: identity('layout'), integration: 'react', render: render as never });

const page = (render: () => ReactNode, options: { layout?: object; stream?: boolean; uses?: unknown[] } = {}) =>
	eco.page<object, ReactNode>({
		identity: identity('report'),
		integration: 'react',
		cache: 'dynamic',
		stream: options.stream ?? false,
		render,
		dependencies: { components: (options.uses ?? []) as never },
		...(options.layout && { layout: options.layout as never }),
	});

const Card = memo(({ children }: { children?: ReactNode }) => <section id={useId()}>{children}</section>);

describe('a lazy script on React Components', () => {
	it.each([{ hydrates: false }, { hydrates: true }])(
		'keeps the content of the Page, the Layout and a Component used twice, hydrating: $hydrates',
		async (options) => {
			const create = () => {
				const Button = component('button', () => <Card>go</Card>);
				const Layout = layout(({ children }) => <main id={useId()}>{children}</main>);
				const Page = page(
					() => (
						<article>
							<Button />
							<Button />
						</article>
					),
					{ layout: Layout, uses: [Button] },
				);
				return { Button, Layout, Page };
			};
			const plain = await renderBody(create().Page, options);
			const { Button, Layout, Page } = create();
			withTrigger(Button, 'button');
			withTrigger(Layout, 'layout');
			withTrigger(Page, 'page');

			const html = await renderBody(Page, options);

			expect(html).toMatch(/<main [^>]*data-eco-trigger="layout"/);
			expect(html).toMatch(/<article data-eco-trigger="page"/);
			expect(html?.match(/<section data-eco-trigger="button"/g)).toHaveLength(2);
			expect(html?.replaceAll(/ data-eco-trigger="[^"]*"/g, '')).toBe(plain);
		},
	);

	it('keeps the trigger of a Page no eco factory made on its own root', async () => {
		const Mdx = Object.assign(() => <h1>Doc</h1>, {
			config: { ...page(() => null, { layout: layout(({ children }) => <main>{children}</main>) }).config },
		});
		withTrigger(Mdx, 'page');

		expect(await renderBody(Mdx)).toBe('<main><h1 data-eco-trigger="page">Doc</h1></main>');
	});

	it('goes inside the element around a Foreign Child, and on a Component in its children', async () => {
		const Inner = withTrigger(
			component('inner', () => <i>in</i>),
			'inner',
		);
		const Outer = withTrigger(
			component('outer', () => (
				<Widget>
					<Inner />
				</Widget>
			)),
			'outer',
		);

		const html = await renderBody(
			page(() => <Outer />, { uses: [Outer, Inner, Widget] }),
			{ hydrates: true },
		);

		expect(html).toMatch(
			/^<eco-foreign-subtree(?![^>]*data-eco-trigger)[^>]*><b data-eco-trigger="outer"><i data-eco-trigger="inner">in<\/i><\/b>/,
		);
	});

	it('goes inside the host of an Island, which has no box to become visible', async () => {
		const Island = withTrigger(
			component('island', () => <p>in</p>),
			'island',
		);

		const { html } = await (
			await createRenderer()
		).renderComponentWithForeignChildren({
			component: Island as unknown as EcoComponent,
			props: {},
			integrationContext: { componentInstanceId: 'n_1' },
		});

		expect(html).toBe('<eco-island style="display:contents"><p data-eco-trigger="island">in</p></eco-island>');
	});

	it('goes on the html element of the Html template', async () => {
		const Html = withTrigger(
			eco.html<ReactNode>({
				identity: identity('html'),
				integration: 'react',
				render: ({ children }) => (
					<html>
						<head />
						<body>{children}</body>
					</html>
				),
			}),
			'document',
		);

		const html = await (
			await render(
				page(() => <p />),
				{ htmlTemplate: Html as never },
			)
		).text();

		expect(html).toMatch(/^<!DOCTYPE html><html data-eco-trigger="document"/i);
	});

	it('is placed in content that arrives late', async () => {
		const { promise, resolve } = Promise.withResolvers<void>();
		const Late = withTrigger(
			component('late', () => <Card>late</Card>),
			'late',
		);
		const Waiting = () => {
			use(promise);
			return <Late />;
		};
		const Page = page(
			() => (
				<main>
					<Suspense fallback="wait">
						<Waiting />
					</Suspense>
				</main>
			),
			{ stream: true, uses: [Late] },
		);

		const reader = (await render(Page)).body!.pipeThrough(new TextDecoderStream()).getReader();
		const { value: shell } = await reader.read();
		resolve();
		let late = '';
		for (let part = await reader.read(); !part.done; part = await reader.read()) late += part.value;

		expect(shell).not.toContain('late</section>');
		expect(late).toMatch(/<section data-eco-trigger="late"[^>]*>late<\/section>/);
		expect(late).not.toContain('eco-trigger-root');
	});

	it('keeps the text of a Component that renders nothing else, and warns with its file', async () => {
		const warn = vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger);
		const Text = withTrigger(
			component('text', () => 'words'),
			'text',
		);

		expect(await renderBody(page(() => <Text />, { uses: [Text] }))).toBe('words');
		expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/src\/text\.tsx .*only text/));
	});

	it('leaves the nodes React hydrates as they are, for each shape of content', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		const Text = () => 'two';
		const Id = () => <u id={useId()} />;
		const create = () => [
			component('text-first', () => (
				<>
					two
					<b />
				</>
			)),
			component('component-first', () => (
				<>
					<Text />
					<b />
					three
				</>
			)),
			component('style-first', () => (
				<>
					<style>{'a{}'}</style>
					<b />
					<Id />
				</>
			)),
			component('list', () => ['x', 'y'].map((key) => <b key={key} />)),
			component('one-in-list', () => <>{[<Id key="x" />]}</>),
			component('children', ({ children }) => children),
			component('children-in-fragment', ({ children }) => (
				<>
					{null}
					{children}
				</>
			)),
			component('nested', () => (
				<>
					{null}
					<>
						<b />
						<Id />
					</>
					<Id />
				</>
			)),
		];
		const renderAll = (components: ReturnType<typeof create>) =>
			renderBody(
				page(
					() => (
						<p>
							one
							{components.map((Lazy, index) => (
								<Lazy key={index}>
									<b />
									<Id />
								</Lazy>
							))}
							four
						</p>
					),
					{ uses: components },
				),
				{ hydrates: true },
			);

		const html = await renderAll(create().map((lazy, index) => withTrigger(lazy, `t${index}`)));

		expect(html?.match(/ data-eco-trigger="/g)).toHaveLength(8);
		expect(html?.replaceAll(/ data-eco-trigger="[^"]*"/g, '')).toBe(await renderAll(create()));
		expect(error).not.toHaveBeenCalled();
	});

	it('leaves late rows in the table they belong to', async () => {
		const { promise, resolve } = Promise.withResolvers<void>();
		const Late = () => {
			use(promise);
			return (
				<tr>
					<td>late</td>
				</tr>
			);
		};
		const Rows = withTrigger(
			component('rows', () => (
				<>
					<tr />
					<Suspense>
						<Late />
					</Suspense>
				</>
			)),
			'rows',
		);
		const Page = page(
			() => (
				<table>
					<tbody>
						<Rows />
					</tbody>
				</table>
			),
			{ stream: true, uses: [Rows] },
		);

		const text = (await render(Page)).text();
		setTimeout(resolve, 20);
		const html = await text;

		expect(html).toContain('<tr data-eco-trigger="rows">');
		expect(html).toMatch(/<table hidden><tbody id="[^"]*"><tr><td>late/);
	});

	it('names the file of an Html template that renders its html element through a component', async () => {
		const Document = ({ children }: { children?: ReactNode }) => (
			<html>
				<head>
					<title>x</title>
				</head>
				<body>{children}</body>
			</html>
		);
		const Html = withTrigger(
			eco.html<ReactNode>({
				identity: identity('html'),
				integration: 'react',
				render: ({ children }) => <Document>{children}</Document>,
			}),
			'document',
		);

		for (const stream of [false, true]) {
			await expect(
				render(
					page(() => <p />, { stream }),
					{ htmlTemplate: Html as never },
				).then((response) => response.text()),
			).rejects.toThrow(/src\/html\.tsx .*<html>/);
		}
	});

	it('names the file of a Component of a streamed Page whose root is a Suspense, ready or not', async () => {
		const Ready = withTrigger(
			component('ready', () => (
				<Suspense>
					<p />
				</Suspense>
			)),
			'ready',
		);

		await expect(renderBody(page(() => <Ready />, { stream: true, uses: [Ready] }))).rejects.toThrow(
			/src\/ready\.tsx .*<Suspense> as its root/,
		);
	});
});
