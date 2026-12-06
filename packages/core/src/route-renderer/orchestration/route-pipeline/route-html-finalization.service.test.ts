import { describe, expect, it, vi } from 'vitest';
import type { IntegrationRendererRenderOptions } from '../../../types/contracts.ts';
import { buildRouteHtmlFinalization } from './route-html-finalization.service.ts';

function createContext(
	overrides: Partial<Parameters<typeof buildRouteHtmlFinalization>[0]> = {},
): Parameters<typeof buildRouteHtmlFinalization>[0] {
	return {
		integrationName: 'test',
		renderOptions: {} as IntegrationRendererRenderOptions,
		getDocumentAttributes: () => undefined,
		getHtmlDocumentContributions: () => undefined,
		applyAttributesToHtmlElement: (html) => html,
		...overrides,
	};
}

describe('route-html-finalization.service', () => {
	it('returns an empty plan when no document attributes or contributions exist', () => {
		const plan = buildRouteHtmlFinalization(createContext());

		expect(plan).toEqual({});
	});

	it('stamps document attributes on the captured route HTML', () => {
		const applyAttributesToHtmlElement = vi.fn((html: string, attributes: Record<string, string>) => {
			return html.replace(
				'<html',
				`<html ${Object.entries(attributes)
					.map(([key, value]) => `${key}="${value}"`)
					.join(' ')}`,
			);
		});

		const plan = buildRouteHtmlFinalization(
			createContext({
				getDocumentAttributes: () => ({ 'data-eco-document-owner': 'react-router' }),
				getHtmlDocumentContributions: () => [{ placement: 'head-append', html: '<meta name="test" />' }],
				applyAttributesToHtmlElement,
			}),
		);

		expect(plan.htmlContributions).toEqual([{ placement: 'head-append', html: '<meta name="test" />' }]);
		expect(plan.finalizeHtml?.('<html><body><main>Page</main></body></html>')).toContain(
			'data-eco-document-owner="react-router"',
		);
		expect(applyAttributesToHtmlElement).toHaveBeenCalledWith('<html><body><main>Page</main></body></html>', {
			'data-eco-document-owner': 'react-router',
		});
	});

	it('prepends robots meta when metadata.robots differs from defaults', () => {
		const plan = buildRouteHtmlFinalization(
			createContext({
				renderOptions: {
					metadata: { title: 'Admin', description: '', robots: { index: false, follow: false } },
				} as IntegrationRendererRenderOptions,
				getHtmlDocumentContributions: () => [{ placement: 'head-append', html: '<meta name="test" />' }],
			}),
		);

		expect(plan.htmlContributions).toEqual([
			{ placement: 'head-append', html: '<meta name="robots" content="noindex, nofollow">' },
			{ placement: 'head-append', html: '<meta name="test" />' },
		]);
	});

	it('appends what the injected dev toolbar hook contributes for the route', () => {
		const devToolbarContribution = vi.fn(() => ({ placement: 'body-append' as const, html: '<script></script>' }));
		const plan = buildRouteHtmlFinalization(
			createContext({
				devToolbarContribution,
				renderOptions: { file: '/tmp/src/pages/index.tsx' } as IntegrationRendererRenderOptions,
			}),
		);

		expect(plan.htmlContributions).toEqual([{ placement: 'body-append', html: '<script></script>' }]);
		expect(devToolbarContribution).toHaveBeenCalledWith({
			routeFile: '/tmp/src/pages/index.tsx',
			integrationName: 'test',
			pagePackage: undefined,
		});
	});
});
