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

function createComponent(id: string, output: () => unknown) {
	return eco.component<object, EcoPagesElement>({
		integration: 'lit',
		identity: { id, file: `src/${id}.lit.ts`, integration: 'lit' },
		render: output as () => EcoPagesElement,
	});
}

/** Renders a Component with a lazy script that returns `output`, or what `around` returns with it as a child. */
async function render(output: () => unknown, around?: (child: unknown) => unknown, id = 'lazy'): Promise<string> {
	const lazy = createComponent(id, output);
	setResolvedLazyTriggers(lazy.config!, [{ triggerId: 't', rules: [] }]);
	const component = around ? createComponent('parent', () => around(lazy({}))) : lazy;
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

	it.each<[string, ((child: unknown) => unknown) | undefined, string]>([
		['alone', undefined, '<b data-eco-trigger="t">x</b>'],
		[
			'in the string of another Component',
			(child) => `<main>${child}</main>`,
			'<main><b data-eco-trigger="t">x</b></main>',
		],
	])('puts its trigger on the string of markup that Kita JSX returns, %s', async (_, around, expected) => {
		expect(await render(() => '<b>x</b>', around)).toBe(expected);
	});

	it.each<[string, string, (child: unknown) => unknown, string]>([
		['text', 'a template', (child) => html`<main>${child}</main>`, 'text'],
		['text', 'a string', (child) => `<main>${child}</main>`, 'text'],
		['1 < 2', 'a template', (child) => html`<main>${child}</main>`, '1 &lt; 2'],
		['Press <Esc>', 'a template', (child) => html`<main>${child}</main>`, 'Press &lt;Esc&gt;'],
	])('keeps the text "%s" inside %s', async (text, _, around, expected) => {
		vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger);

		expect(await render(() => text, around, 'label')).toBe(`<main>${expected}</main>`);
	});

	it('keeps text, and warns with the file that its script never loads', async () => {
		const warn = vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger);

		expect(await render(() => 'text')).toBe('text');
		expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/src\/lazy\.lit\.ts .*only text/));
	});
});
