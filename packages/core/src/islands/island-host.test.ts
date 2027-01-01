import { describe, expect, it } from 'vitest';
import {
	buildIslandHostAttributes,
	ECO_ISLAND_HOST_ATTRIBUTE,
	ECO_ISLAND_INTEGRATION_ATTRIBUTE,
	finalizeIslandComponentRender,
	stampIslandHost,
} from './island-host.ts';
import { createTriggerRoot, wrapMarkup } from '../eco/lazy-trigger-root.ts';

describe('island host attributes', () => {
	it('builds the island host marker contract', () => {
		const attributes = buildIslandHostAttributes({
			integrationName: 'react',
			componentInstanceId: 'host_n_1',
			componentKey: 'eco-component-1',
			props: { count: 1 },
		});

		expect(attributes[ECO_ISLAND_HOST_ATTRIBUTE]).toBe('');
		expect(attributes['data-eco-component-id']).toBe('host_n_1');
		expect(attributes[ECO_ISLAND_INTEGRATION_ATTRIBUTE]).toBe('react');
		expect(attributes['data-eco-component-key']).toBe('eco-component-1');
		expect(attributes['data-eco-props']).toBe(btoa(JSON.stringify({ count: 1 })));
	});

	it('encodes props with non-Latin-1 text as base64 of their UTF-8 JSON', () => {
		const props = { label: '10 €', city: '東京', icon: '🙂' };

		const attributes = buildIslandHostAttributes({
			integrationName: 'react',
			componentInstanceId: 'host_n_2',
			props,
		});

		expect(attributes['data-eco-props']).toBe('eyJsYWJlbCI6IjEwIOKCrCIsImNpdHkiOiLmnbHkuqwiLCJpY29uIjoi8J+ZgiJ9');
	});

	it('does not stamp a lone Foreign Subtree token as an Island Host', () => {
		const render = { html: '__kitajs_foreign_subtree__root__1__', integrationName: 'lit' };

		expect(
			finalizeIslandComponentRender({ integrationContext: { componentInstanceId: 'host_n_1' } }, render, [
				{ kind: 'script' },
			]),
		).toBe(render);
	});

	it('finalizes component renders that ship client scripts', () => {
		const result = finalizeIslandComponentRender(
			{ integrationContext: { componentInstanceId: 'host_n_2' } },
			{
				html: '<div></div>',
				integrationName: 'lit',
				rootAttributes: {} as Record<string, string>,
			},
			[{ kind: 'script' }],
		);

		expect(result.rootAttributes?.[ECO_ISLAND_HOST_ATTRIBUTE]).toBe('');
		expect(result.rootAttributes?.[ECO_ISLAND_INTEGRATION_ATTRIBUTE]).toBe('lit');
	});

	it('does not finalize component renders whose own assets ship no client script', () => {
		const result = finalizeIslandComponentRender(
			{ integrationContext: { componentInstanceId: 'host_n_3' } },
			{
				html: '<div></div>',
				integrationName: 'lit',
				rootAttributes: {} as Record<string, string>,
			},
			[{ kind: 'stylesheet' }],
		);

		expect(result.rootAttributes).toEqual({});
	});

	it('does not finalize a render with two root elements', () => {
		const render = { html: '<p>a</p><p>b</p>', integrationName: 'lit' };

		const result = finalizeIslandComponentRender(
			{ integrationContext: { componentInstanceId: 'host_n_4' } },
			render,
			[{ kind: 'script' }],
		);

		expect(result).toBe(render);
	});
});

describe('stampIslandHost', () => {
	const stamp = (html: string) => {
		const render = { html, integrationName: 'lit' };
		return stampIslandHost({ integrationContext: { componentInstanceId: 'host_n_1' } }, render, true);
	};

	it('stamps a root that is no Island Host', () => {
		expect(stamp('<div><p data-eco-island=""></p></div>')).toHaveProperty('rootAttributes');
	});

	it('leaves a root that is an Island Host already', () => {
		expect(stamp('<div data-eco-island="" data-eco-component-id="inner"></div>')).not.toHaveProperty(
			'rootAttributes',
		);
	});

	it('reads the root as written, so a lazy trigger wrapper hides the Island Host in it', () => {
		const wrapped = wrapMarkup('<div data-eco-island=""></div>', createTriggerRoot('eco-trigger-1', 'a.tsx'));

		expect(stamp(wrapped)).toHaveProperty('rootAttributes');
	});
});
