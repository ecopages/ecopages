import { describe, expect, it, vi } from 'vitest';
import { eco, type EcoComponent, type EcoFunctionComponent } from '@ecopages/core';
import { HttpError } from '@ecopages/core/errors';
import type { ComponentRenderInput, ComponentRenderResult } from '@ecopages/core/integration';
import type { IntegrationRenderer } from '@ecopages/core/integration';
import type { AssetResolver } from '@ecopages/core/integration';
import {
	createDeferredIntegrationPlugin,
	htmlDocumentHead,
	renderFilesystemPageAndExplicitView,
	type AnyIntegrationPlugin,
} from './index.ts';

type ComponentConfig = NonNullable<EcoComponent['config']>;

/**
 * What the contract asks an Integration to build for a Component.
 *
 * @remarks
 * The Component renders `<tag>{props.text}{children}{embedded Components}</tag>`
 * in the Integration's own syntax. `children` is rendered only when
 * `acceptsChildren` is set. `config` carries identity and declared scripts
 * only; the factory adds the Integration name and the `embed` dependencies.
 * `asLayout` declares it as a layout, which is what a view's `layout` takes.
 */
export type RendererContractComponentSpec = {
	tag: string;
	asLayout?: boolean;
	acceptsChildren?: boolean;
	config?: Pick<ComponentConfig, 'identity' | 'dependencies'>;
	embed?: EcoComponent[];
};

/**
 * What the contract asks an Integration to build for a view.
 *
 * @remarks
 * The view renders `<section>{text}</section>`. `layout` wraps it, `title` is
 * its page metadata title and `fail` makes it throw an Error with that message.
 */
export type RendererContractViewSpec = {
	text: string;
	layout?: EcoComponent;
	title?: string;
	fail?: string;
};

export type RendererContractRendererOptions = {
	integrations: AnyIntegrationPlugin[];
	processDependencies: AssetResolver['processDependencies'];
};

/**
 * Everything one Integration supplies to {@link describeRendererContract}.
 */
export type RendererContractHarness = {
	/** Integration name the renderer reports and stamps. */
	name: string;
	/** Message prefix core puts on a failed route render. */
	errorPrefix: string;
	/** File key for filesystem and explicit-view renders. @default '/app/views/contract.tsx' */
	viewFile?: string;
	/**
	 * Whether a Component with a client script renders as one root element, so core stamps it as an Island Host. A
	 * Lit render opens with a marker comment, so it does not.
	 *
	 * @default true
	 */
	stampsIslandHost?: boolean;
	/**
	 * Builds a renderer over an app config that owns `integrations`.
	 *
	 * @remarks
	 * Its document shell must print `metadata.title` in `<head>` and the page in `<body>`.
	 */
	createRenderer(
		options: RendererContractRendererOptions,
	): IntegrationRenderer<unknown> | Promise<IntegrationRenderer<unknown>>;
	makeComponent(spec: RendererContractComponentSpec): EcoComponent;
	makeView(spec: RendererContractViewSpec): EcoComponent;
};

const DEFERRED_WIDGET_HTML = '<button data-testid="deferred-widget">Deferred widget</button>';

function createDeferredWidget(): EcoComponent {
	return eco.component<Record<string, unknown>, string>({
		identity: {
			id: 'deferred-widget',
			file: 'components/deferred-widget.deferred.tsx',
			integration: 'deferred',
		},
		integration: 'deferred',
		render: () => DEFERRED_WIDGET_HTML,
	}) as unknown as EcoComponent;
}

/**
 * Registers the behaviour every Integration renderer owes core.
 *
 * @remarks
 * Core owns the shared render pipeline (status, headers, partial views, island
 * host attributes) against a test renderer. These rows pin what each real
 * renderer must add on top of it: structured output and name, the foreign
 * subtree payload, island stamping, foreign boundaries, a deferred layout that
 * leaves no marker behind, explicit view and filesystem page parity, a layout
 * that drops its children being reported, and a failed render that keeps core's message prefix and the original error as
 * `cause`. Framework-specific cases stay in the Integration's own tests.
 */
export function describeRendererContract(harness: RendererContractHarness): void {
	const { name, errorPrefix, makeComponent, makeView } = harness;
	const viewFile = harness.viewFile ?? '/app/views/contract.tsx';
	const { stampsIslandHost = true } = harness;

	const createPlainRenderer = () =>
		harness.createRenderer({
			integrations: [],
			processDependencies: vi.fn(async () => []) as never,
		});

	const islandComponent = () =>
		makeComponent({
			tag: 'h2',
			config: {
				identity: {
					id: 'contract-island',
					file: 'src/components/contract-island.tsx',
					integration: name,
				},
				dependencies: { scripts: ['./contract-island.script.ts'] },
			},
		});

	describe(`${name} renderer contract`, () => {
		it('renders a component as structured output named after the Integration', async () => {
			const renderer = await createPlainRenderer();

			const result = await renderer.renderComponent({
				component: makeComponent({ tag: 'h2' }),
				props: { text: 'Hello contract' },
			});

			expect(result.integrationName).toBe(name);
			expect(result.html).toContain('<h2>Hello contract</h2>');
		});

		it('returns the plain component render result for a foreign subtree', async () => {
			const renderer = await createPlainRenderer();

			const result = await renderer.renderComponentWithForeignChildren({
				component: makeComponent({ tag: 'section' }),
				props: { text: 'Foreign subtree' },
			});

			expect(result).toMatchObject({
				integrationName: name,
			});
			expect(result.html).toContain('<section>Foreign subtree</section>');
		});

		it(
			stampsIslandHost
				? 'stamps island host attributes when the instance has client scripts'
				: 'stamps no island host on a render that opens with a marker',
			async () => {
				const renderer = await createPlainRenderer();

				const result = await renderer.renderComponent({
					component: islandComponent(),
					props: { text: 'Island' },
					integrationContext: { componentInstanceId: 'contract-island-1' },
				});

				expect(result.rootAttributes?.['data-eco-island']).toBe(stampsIslandHost ? '' : undefined);
				expect(result.rootAttributes?.['data-eco-island-integration']).toBe(
					stampsIslandHost ? name : undefined,
				);
				expect(result.rootAttributes?.['data-eco-component-id']).toBe(
					stampsIslandHost ? 'contract-island-1' : undefined,
				);
			},
		);

		it('resolves foreign boundaries without marking the shell as an island host', async () => {
			const renderDeferred = vi.fn(async (input: ComponentRenderInput): Promise<ComponentRenderResult> => ({
				html: DEFERRED_WIDGET_HTML,
				integrationName: 'deferred',
				rootAttributes: {
					'data-eco-component-id':
						(input.integrationContext as { componentInstanceId?: string } | undefined)
							?.componentInstanceId ?? 'missing',
				},
			}));
			const renderer = await harness.createRenderer({
				integrations: [createDeferredIntegrationPlugin({ renderComponent: renderDeferred })],
				processDependencies: vi.fn(async () => []) as never,
			});

			const result = await renderer.renderComponentWithForeignChildren({
				component: makeComponent({ tag: 'main', embed: [createDeferredWidget()] }),
				props: { text: 'Host text' },
				integrationContext: { componentInstanceId: 'host' },
			});

			expect(result.html).toContain('Host text');
			expect(result.html).toContain(
				'<button data-testid="deferred-widget" data-eco-component-id="host_n_1">Deferred widget</button>',
			);
			expect(result.rootAttributes?.['data-eco-island']).toBeUndefined();
			expect(renderDeferred).toHaveBeenCalledTimes(1);
		});

		it('renders a deferred foreign layout without markers and keeps the explicit view equal to the page', async () => {
			const renderer = await harness.createRenderer({
				integrations: [createDeferredIntegrationPlugin()],
				processDependencies: vi.fn(async () => []) as never,
			});
			const layout = makeComponent({
				tag: 'main',
				acceptsChildren: true,
				asLayout: true,
				embed: [createDeferredWidget()],
			});
			const view = makeView({ text: 'Route page', title: 'Contract title', layout });

			const { pageHtml, explicitHtml } = await renderFilesystemPageAndExplicitView(renderer, view, {}, viewFile);

			expect(explicitHtml).toContain('Route page');
			expect(explicitHtml).toContain(DEFERRED_WIDGET_HTML);
			expect(htmlDocumentHead(explicitHtml)).toContain('Contract title');
			expect(htmlDocumentHead(explicitHtml)).toBe(htmlDocumentHead(pageHtml));
			expect(explicitHtml).toBe(pageHtml);
		});

		it('reports a layout that does not render its children', async () => {
			const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
			const renderer = await createPlainRenderer();
			const layout = makeComponent({ tag: 'aside', asLayout: true });
			const view = makeView({ text: 'Dropped page', layout });

			try {
				await renderer.renderExplicitView(
					view as EcoFunctionComponent<Record<string, unknown>, unknown>,
					{},
					{},
				);

				expect(warn.mock.calls.map((call) => call.join(' '))).toContainEqual(
					expect.stringMatching(/Layout .+ \(.+\) did not render its children/),
				);
			} finally {
				warn.mockRestore();
			}
		});

		it('fails a view that throws with the core error prefix and the cause', async () => {
			const renderer = await createPlainRenderer();
			const view = makeView({ text: 'Never rendered', fail: 'page failed' });

			const error = await renderer
				.renderExplicitView(view as EcoFunctionComponent<Record<string, unknown>, unknown>, {}, {})
				.then(
					() => undefined,
					(rejection: unknown) => rejection,
				);

			expect(error).toMatchObject({ name: 'PageRenderError' });
			expect(error).not.toBeInstanceOf(HttpError);
			expect((error as Error).message).toBe(`${errorPrefix}: page failed`);
			expect((error as Error).cause).toBeInstanceOf(Error);
			expect(((error as Error).cause as Error).message).toBe('page failed');
		});
	});
}

/**
 * Component and view factories for Integrations whose Components return HTML strings.
 *
 * @remarks
 * Shared by the Integrations that render Components as trusted markup strings
 * (kitajs, mdx and lit). Integrations with their own syntax write their own.
 */
export function createStringMarkupContractFactories(
	name: string,
): Pick<RendererContractHarness, 'makeComponent' | 'makeView'> {
	return {
		makeComponent({ tag, acceptsChildren, asLayout, config, embed }) {
			const identity =
				config?.identity ??
				(asLayout ? { id: 'contract-layout', file: 'layouts/contract.tsx', integration: name } : undefined);
			const dependencies = { ...config?.dependencies, ...(embed ? { components: embed } : {}) };
			const renderMarkup = (props: Record<string, unknown>) =>
				`<${tag}>${props.text ?? ''}${acceptsChildren ? String(props.children ?? '') : ''}${(embed ?? [])
					.map((component) => String((component as unknown as (props: object) => unknown)({})))
					.join('')}</${tag}>`;

			return (asLayout
				? eco.layout<string>({
						integration: name,
						identity,
						dependencies,
						render: (props) => renderMarkup({ ...props }),
					})
				: eco.component<Record<string, unknown>, string>({
						integration: name,
						identity,
						dependencies,
						render: renderMarkup,
					})) as unknown as EcoComponent;
		},
		makeView({ text, layout, title, fail }) {
			return eco.page<Record<string, unknown>, string>({
				integration: name,
				layout: layout as never,
				metadata: () => ({ title: title ?? 'Contract', description: title ?? 'Contract' }),
				render: () => {
					if (fail) {
						throw new Error(fail);
					}
					return `<section>${text}</section>`;
				},
			}) as unknown as EcoComponent;
		},
	};
}
