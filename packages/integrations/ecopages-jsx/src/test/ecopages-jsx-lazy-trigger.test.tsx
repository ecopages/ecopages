/** @jsxImportSource @ecopages/jsx */
import '@ecopages/radiant/server/install-ssr-runtime';
import { path } from '@ecopages/file-system/path';
import { describe, expect, it, vi } from 'vitest';
import { eco, type EcoComponent, type HtmlTemplateProps } from '@ecopages/core';
import type { JsxCustomElementAttributes, JsxRenderable } from '@ecopages/jsx';
import { RadiantElement, customElement } from '@ecopages/radiant';
import { createTestAppConfig } from '@ecopages/testing';
import { setResolvedLazyTriggers } from '../../../../core/src/eco/component-internal-state.ts';
import { appLogger } from '../../../../core/src/global/app-logger.ts';
import { createEcopagesJsxRenderer } from '../ecopages-jsx-renderer.ts';
import { EcopagesJsxPlugin } from '../ecopages-jsx.plugin.ts';

declare module '@ecopages/jsx' {
	interface JsxCustomIntrinsicElements {
		'ecopages-jsx-lazy-trigger-host': JsxCustomElementAttributes<HTMLElement>;
	}
}

class LazyTriggerHost extends RadiantElement {
	override render() {
		return <span>host</span>;
	}
}
customElement('ecopages-jsx-lazy-trigger-host')(LazyTriggerHost);

const TRIGGER_ID = 'eco-trigger-lazy-host';

const fixtureFile = (name: string) => path.fromFileUrl(new URL(`./${name}`, import.meta.url));

class TestEcopagesJsxRenderer extends createEcopagesJsxRenderer({ radiantSsrEnabled: true }) {
	protected override async getHtmlTemplate(): Promise<EcoComponent<HtmlTemplateProps>> {
		return (({ children }: { children: JsxRenderable }) => (
			<html>
				<body>{children}</body>
			</html>
		)) as unknown as EcoComponent<HtmlTemplateProps>;
	}

	protected override async resolveDependencies(): Promise<[]> {
		return [];
	}
}

function FormHost(props: { label: string }) {
	return <LazyTriggerHost class="form-host">{props.label}</LazyTriggerHost>;
}

/**
 * Renders a Component with an `on:idle` script inside a parent Component, as a Page renders it, and returns the
 * parent's HTML.
 */
async function renderInParent(render: () => JsxRenderable): Promise<string> {
	const appConfig = await createTestAppConfig({ integrations: [new EcopagesJsxPlugin()] });
	const Lazy = eco.component<{}, JsxRenderable>({
		integration: 'ecopages-jsx',
		identity: { id: 'lazy-trigger-form', file: fixtureFile('lazy-trigger-form.tsx'), integration: 'ecopages-jsx' },
		dependencies: { scripts: [{ src: './form.script.ts', lazy: { 'on:idle': true } }] },
		render,
	});
	setResolvedLazyTriggers(Lazy.config!, [
		{ triggerId: TRIGGER_ID, rules: [{ 'on:idle': { scripts: ['/assets/form.js'] } }] },
	]);
	const Parent = eco.component<{}, JsxRenderable>({
		integration: 'ecopages-jsx',
		identity: {
			id: 'lazy-trigger-parent',
			file: fixtureFile('lazy-trigger-parent.tsx'),
			integration: 'ecopages-jsx',
		},
		dependencies: { components: [Lazy] },
		render: () => (
			<section>
				<Lazy />
			</section>
		),
	});
	const renderer = new TestEcopagesJsxRenderer({
		appConfig,
		assetResolver: { processDependencies: vi.fn(async () => []) } as never,
		resolvedIntegrationDependencies: [],
	});

	return (await renderer.renderComponentWithForeignChildren({ component: Parent, props: {} })).html;
}

const stampedHost = new RegExp(`<ecopages-jsx-lazy-trigger-host\\b(?=[^>]*data-eco-trigger="${TRIGGER_ID}")[^>]*>`);

describe('Ecopages JSX lazy trigger', () => {
	it('stamps the trigger on a custom element root returned by a nested component', async () => {
		const html = await renderInParent(() => <FormHost label="Send" />);

		expect(html).toMatch(stampedHost);
	});

	it('stamps the trigger on a custom element root the component renders itself', async () => {
		const html = await renderInParent(() => <ecopages-jsx-lazy-trigger-host class="form-host" />);

		expect(html).toMatch(stampedHost);
	});

	it('stamps the trigger on a custom element root with a key', async () => {
		const html = await renderInParent(() => <FormHost key="form" label="Send" />);

		expect(html).toMatch(stampedHost);
		expect(html).toContain('Send');
	});

	it('stamps the first element of a fragment when it has a key, and only that one', async () => {
		const html = await renderInParent(() => (
			<>
				<div key="first">first</div>
				<p>second</p>
			</>
		));

		expect(html).toContain(`<div data-eco-trigger="${TRIGGER_ID}">first</div><p>second</p>`);
	});

	it('stamps the trigger on a custom element root passed an undefined trigger attribute', async () => {
		const passedProps = { 'data-eco-trigger': undefined };
		const html = await renderInParent(() => <ecopages-jsx-lazy-trigger-host {...passedProps} />);

		expect(html).toMatch(stampedHost);
	});

	it('stamps the trigger on a plain element root', async () => {
		const html = await renderInParent(() => (
			<div>
				<FormHost label="Send" />
			</div>
		));

		expect(html).toContain(`<div data-eco-trigger="${TRIGGER_ID}">`);
	});

	it('leaves a component that renders nothing empty', async () => {
		expect(await renderInParent(() => null)).toBe('<section></section>');
	});

	it('keeps the text of a component that renders nothing else, and warns with its file', async () => {
		const warn = vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger);

		expect(await renderInParent(() => 'text')).toBe('<section>text</section>');
		expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/lazy-trigger-form\.tsx .*only text/));
	});
});
