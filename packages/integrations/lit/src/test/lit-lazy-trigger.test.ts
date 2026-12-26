import { eco, type EcoComponent, type EcoPagesElement } from '@ecopages/core';
import { createTestAppConfig } from '@ecopages/testing';
import { html, nothing } from 'lit';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import { describe, expect, it, vi } from 'vitest';
import { setResolvedLazyTriggers } from '../../../../core/src/eco/component-internal-state.ts';
import { appLogger } from '../../../../core/src/global/app-logger.ts';
import { ensureLitDomShim } from '../dom-shim.ts';
import { LitRenderer } from '../lit-renderer.ts';
import { LitPlugin } from '../lit.plugin.ts';

ensureLitDomShim();

async function render(output: () => unknown): Promise<string> {
	const component = eco.component<object, EcoPagesElement>({
		integration: 'lit',
		identity: { id: 'lazy', file: 'src/lazy.lit.ts', integration: 'lit' },
		render: output as () => EcoPagesElement,
	});
	setResolvedLazyTriggers(component.config!, [{ triggerId: 't', rules: [] }]);
	const renderer = new LitRenderer({
		appConfig: await createTestAppConfig({ integrations: [new LitPlugin()] }),
		assetResolver: { processDependencies: async () => [] } as never,
		resolvedIntegrationDependencies: [],
	});
	const result = await renderer.renderComponentWithForeignChildren({
		component: component as EcoComponent,
		props: {},
	});
	return result.html.replaceAll(/<!--.*?-->|<\?>/g, '');
}

describe('a lazy script on a Lit Component', () => {
	it.each<[string, () => unknown, string]>([
		['a template', () => html`<b class=${'a'}>x</b>`, '<b data-eco-trigger="t" class="a">x</b>'],
		['a template in a template', () => html`${html`<b>x</b>`}`, '<b data-eco-trigger="t">x</b>'],
		['unsafeHTML', () => unsafeHTML('<b>x</b>'), '<b data-eco-trigger="t">x</b>'],
		['a list', () => [html`<b>1</b>`, html`<b>2</b>`], '<b data-eco-trigger="t">1</b><b>2</b>'],
		['nothing', () => nothing, ''],
	])('puts its trigger on %s', async (_, output, expected) => {
		expect(await render(output)).toBe(expected);
	});

	it('keeps text, and warns with the file that its script never loads', async () => {
		const warn = vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger);

		expect(await render(() => 'text')).toBe('text');
		expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/src\/lazy\.lit\.ts .*only text/));
	});
});
