import { describe, expect, it } from 'vitest';
import { eco } from '../../eco/eco.ts';
import type { EcoComponent, EcoPagesElement, HtmlTemplateProps } from '../../types/contracts.ts';
import {
	createMockAppConfig,
	createMockIntegrationPlugin,
	testAssetService,
} from './integration-renderer.test-fixtures.ts';
import { createIntegrationRenderer, type IntegrationRenderer } from './integration-renderer.ts';

type Render = (props: Record<string, unknown>) => string;

const component = (name: string, integration: string, options: Record<string, unknown> = {}) =>
	eco.component<object, string>({
		identity: { id: name, file: `/app/${name}.ts`, integration },
		integration,
		render: (props) => `<i>${(props as { children?: string }).children ?? ''}</i>`,
		...options,
	}) as unknown as EcoComponent<object>;

/** Two Integrations that record what core says hydrates: `hydrating` hydrates its Pages, `other` does not. */
function createApp() {
	const hydrates: Record<string, boolean | undefined> = {};
	const renderers = new Map<string, IntegrationRenderer<EcoPagesElement>>();
	const names = ['hydrating', 'other'];
	const appConfig = createMockAppConfig({
		integrations: names.map((name) =>
			createMockIntegrationPlugin({
				name,
				extensions: [],
				getRenderer: () => renderers.get(name),
				getResolvedIntegrationDependencies: () => [],
			}),
		),
	});
	const Html = component('html', 'hydrating') as unknown as EcoComponent<HtmlTemplateProps>;
	for (const name of names) {
		const Renderer = createIntegrationRenderer(name, {
			hydratesPages: name === 'hydrating',
			isolatesIsland: () => true,
			renderComponent: async (input) => {
				hydrates[input.component.config!.identity!.id] = input.hydrates;
				const html = (input.component as unknown as Render)({ ...input.props, children: input.children });
				return { html, canAttachAttributes: true, integrationName: name };
			},
		});
		class TestRenderer extends Renderer {
			protected override async getHtmlTemplate() {
				return Html;
			}
		}
		renderers.set(name, new TestRenderer({ appConfig, assetResolver: testAssetService }));
	}
	return { hydrates, renderer: (name: string) => renderers.get(name)! };
}

describe('the hydration value of a render', () => {
	const createPage = (integration: string, foreignOwner: string) => {
		const Child = component('child', foreignOwner);
		return eco.page({
			identity: { id: 'page', file: '/app/page.ts', integration },
			integration,
			dependencies: { components: [Child] },
			layout: [component('own-layout', integration), component('foreign-layout', foreignOwner)],
			render: () => (Child as unknown as Render)({}),
		} as never) as unknown as EcoComponent<object>;
	};

	it('is set for a Page that hydrates, its own Layout and a Foreign Child, and not for the rest', async () => {
		const { hydrates, renderer } = createApp();

		await renderer('hydrating').executeExplicitView(createPage('hydrating', 'other'), {});

		expect(hydrates).toEqual({
			page: true,
			'own-layout': true,
			'foreign-layout': false,
			child: true,
			html: false,
		});
	});

	it('is set only for the Foreign Child of a Page whose Integration does not hydrate', async () => {
		const { hydrates, renderer } = createApp();

		await renderer('other').executeExplicitView(createPage('other', 'hydrating'), {});

		expect(hydrates).toEqual({
			page: false,
			'own-layout': false,
			'foreign-layout': false,
			child: true,
			html: false,
		});
	});

	it.each([
		[true, true],
		[undefined, false],
	])('of a partial root with island %s is %s', async (island, expected) => {
		const { hydrates, renderer } = createApp();
		const View = component('view', 'hydrating', { island });
		await renderer('hydrating').renderExplicitPartial(View, {}, {});

		expect(hydrates).toEqual({ view: expected });
	});
});
