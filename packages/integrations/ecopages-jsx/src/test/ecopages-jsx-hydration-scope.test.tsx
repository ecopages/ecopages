/** @jsxImportSource @ecopages/jsx */
import { describe, expect, it, vi } from 'vitest';
import { finalizeEcoPagesConfig } from '@ecopages/core/config';
import { eco, type EcoComponent, type HtmlTemplateProps } from '@ecopages/core';
import type { JsxCustomElementAttributes, JsxRenderable } from '@ecopages/jsx';
import { installLightDomShim } from '@ecopages/radiant/server/light-dom-shim';
import { createEcopagesJsxRenderer } from '../ecopages-jsx-renderer.ts';
import { EcopagesJsxPlugin } from '../ecopages-jsx.plugin.ts';

type IntrinsicContractElement = HTMLElement & { count?: number };

declare module '@ecopages/jsx' {
	interface JsxCustomIntrinsicElements {
		'ecopages-jsx-hydration-scope-probe': JsxCustomElementAttributes<IntrinsicContractElement, { count?: number }>;
		'ecopages-jsx-layout-host-probe': JsxCustomElementAttributes<HTMLElement>;
	}
}

const TestConfig = await finalizeEcoPagesConfig({
	robotsTxt: {
		preferences: {
			'*': [],
		},
	},
	integrations: [new EcopagesJsxPlugin()],
	defaultMetadata: {
		title: 'Ecopages',
		description: 'Ecopages',
	},
	baseUrl: 'http://localhost:3000',
});

class TestEcopagesJsxRenderer extends createEcopagesJsxRenderer({ radiantSsrEnabled: true }) {
	protected override async getHtmlTemplate(): Promise<EcoComponent<HtmlTemplateProps>> {
		return RouteHtmlTemplate as unknown as EcoComponent<HtmlTemplateProps>;
	}

	protected override async resolveDependencies(): Promise<[]> {
		return [];
	}
}

const RouteHtmlTemplate = ({ children }: { children: JsxRenderable }) => {
	return (
		<html>
			<head>
				<meta name="description" content="hydration scope regression" />
				<link rel="canonical" href="https://example.test/docs" />
			</head>
			<body>
				<main data-document-root on:click={() => undefined}>
					{children}
				</main>
			</body>
		</html>
	);
};

describe('EcopagesJsxRenderer hydration scope', () => {
	it('renders the page shell in plain mode while intrinsic Radiant hosts keep local hydrate markers', async () => {
		const hydrationScopeTestTag = 'ecopages-jsx-hydration-scope-probe';
		installLightDomShim();
		const [{ RadiantElement }, { customElement }] = await Promise.all([
			import('@ecopages/radiant/core/radiant-element'),
			import('@ecopages/radiant/decorators/custom-element'),
		]);

		if (!customElements.get(hydrationScopeTestTag)) {
			@customElement(hydrationScopeTestTag)
			class HydrationScopeProbeElement extends RadiantElement {
				override render() {
					return (
						<button on:click={() => undefined} data-host-count="2">
							Host
						</button>
					);
				}
			}
			void HydrationScopeProbeElement;
		}

		const renderer = new TestEcopagesJsxRenderer({
			appConfig: TestConfig,
			assetResolver: {
				processDependencies: vi.fn(async () => []),
			} as never,
			resolvedIntegrationDependencies: [],
		});

		const Layout = eco.layout<JsxRenderable>({
			integration: 'ecopages-jsx',
			render: ({ children }) => (
				<section data-layout-root on:click={() => undefined}>
					<a href="/docs/getting-started/introduction">Docs</a>
					{children}
					<ecopages-jsx-hydration-scope-probe count={2} />
				</section>
			),
		});

		const Page = eco.page<{ label: string }, JsxRenderable>({
			integration: 'ecopages-jsx',
			layout: Layout,
			render: ({ label }) => (
				<article data-view-root on:click={() => undefined}>
					{label}
				</article>
			),
		});

		const body = await renderer.render({
			params: {},
			query: {},
			props: { label: 'Route page' },
			file: '/app/pages/index.tsx',
			resolvedDependencies: [],
			metadata: {
				title: 'Route page',
				description: 'Route page',
			},
			Page: Page as EcoComponent<Record<string, unknown>, JsxRenderable>,
			Layout: Layout as unknown as EcoComponent<Record<string, unknown>, JsxRenderable>,
			HtmlTemplate: RouteHtmlTemplate as unknown as EcoComponent<HtmlTemplateProps>,
			pageProps: { label: 'Route page' },
		});

		const html = await new Response(body as BodyInit).text();
		const customElementMatch = html.match(
			new RegExp(`<${hydrationScopeTestTag}[^>]*>([\\s\\S]*?)<\\/${hydrationScopeTestTag}>`),
		);

		expect(customElementMatch).not.toBeNull();

		const customElementIndexes = Array.from(
			customElementMatch![1].matchAll(/data-radiant-jsx-bind-(\d+)/g),
			(match) => Number(match[1]),
		);
		const pageHtml = html.replace(customElementMatch![0], '');
		const pageLevelIndexes = Array.from(pageHtml.matchAll(/data-radiant-jsx-bind-(\d+)/g), (match) =>
			Number(match[1]),
		);
		const uniqueCustomElementIndexes = Array.from(new Set(customElementIndexes)).sort(
			(left, right) => left - right,
		);
		const uniquePageLevelIndexes = Array.from(new Set(pageLevelIndexes)).sort((left, right) => left - right);

		expect(html).toContain('<html>');
		expect(html).toContain('<head>');
		expect(html).toContain('<body>');
		expect(html).not.toMatch(/<html[^>]*data-radiant-jsx-bind-/);
		expect(html).not.toMatch(/<head[^>]*data-radiant-jsx-bind-/);
		expect(html).not.toMatch(/<body[^>]*data-radiant-jsx-bind-/);
		expect(html).not.toMatch(/<meta[^>]*data-radiant-jsx-bind-/);
		expect(html).not.toMatch(/<link[^>]*data-radiant-jsx-bind-/);
		expect(html).not.toMatch(/<main[^>]*data-radiant-jsx-bind-/);
		expect(html).not.toMatch(/<section[^>]*data-radiant-jsx-bind-/);
		expect(html).not.toMatch(/<article[^>]*data-radiant-jsx-bind-/);
		expect(html).not.toMatch(/<a[^>]*data-radiant-jsx-bind-/);
		expect(uniquePageLevelIndexes).toEqual([]);
		expect(uniqueCustomElementIndexes.length).toBeGreaterThan(1);
		expect(uniqueCustomElementIndexes).toEqual(
			Array.from({ length: uniqueCustomElementIndexes.length }, (_value, index) => index),
		);
	});

	it('composes a Layout whose children sit directly inside a Radiant host with its own view', async () => {
		installLightDomShim();
		const [{ RadiantElement }, { customElement }] = await Promise.all([
			import('@ecopages/radiant/core/radiant-element'),
			import('@ecopages/radiant/decorators/custom-element'),
		]);

		@customElement('ecopages-jsx-layout-host-probe')
		class LayoutHostProbeElement extends RadiantElement {
			override render() {
				return <div data-host-frame>{this.slotted}</div>;
			}
		}
		void LayoutHostProbeElement;

		const renderer = new TestEcopagesJsxRenderer({
			appConfig: TestConfig,
			assetResolver: {
				processDependencies: vi.fn(async () => []),
			} as never,
			resolvedIntegrationDependencies: [],
		});
		const Layout = eco.layout<JsxRenderable>({
			integration: 'ecopages-jsx',
			render: ({ children }) => <ecopages-jsx-layout-host-probe>{children}</ecopages-jsx-layout-host-probe>,
		});
		const Page = eco.page<{}, JsxRenderable>({
			integration: 'ecopages-jsx',
			layout: Layout,
			render: () => <article>Route page</article>,
		});
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

		try {
			const body = await renderer.render({
				params: {},
				query: {},
				props: {},
				file: '/app/pages/index.tsx',
				resolvedDependencies: [],
				metadata: { title: 'Route page', description: 'Route page' },
				Page: Page as EcoComponent<Record<string, unknown>, JsxRenderable>,
				Layout: Layout as unknown as EcoComponent<Record<string, unknown>, JsxRenderable>,
				HtmlTemplate: RouteHtmlTemplate as unknown as EcoComponent<HtmlTemplateProps>,
				pageProps: {},
			});
			const html = await new Response(body as BodyInit).text();

			expect(html).toMatch(/<div[^>]*data-host-frame[^>]*>.*<article>Route page<\/article>.*<\/div>/s);
			expect(html).not.toContain('eco-layout-children');
			expect(warn.mock.calls.flat().join(' ')).not.toContain('did not render its children');
		} finally {
			warn.mockRestore();
		}
	});
});
