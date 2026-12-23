import { describe, expect, test } from 'vitest';
import type { EcoComponent } from '@ecopages/core';
import { runWithComponentRenderContext } from '@ecopages/core/integration';
import { invokeContentEntry } from '../ownership.ts';

type TestContentEntryComponent = EcoComponent & ((props: Record<string, unknown>) => unknown);

describe('invokeContentEntry', () => {
	const invoke = (integration: string | undefined) =>
		invokeContentEntry(
			'/app/src/content/docs/intro.mdx',
			integration,
			(() => 'content') as unknown as TestContentEntryComponent,
			() => 'inline',
		);

	test.each([
		{ owner: 'react', lane: 'ecopages-jsx' },
		{ owner: 'ecopages-jsx', lane: 'react' },
	])('throws for a $owner entry in a $lane lane that cannot hand it off', async ({ owner, lane }) => {
		await expect(
			runWithComponentRenderContext({ currentIntegration: lane }, async () => invoke(owner)),
		).rejects.toThrow(`is owned by the "${owner}" integration`);
	});

	test('renders the entry itself in the owning lane, with no owner and outside any render', async () => {
		const owned = await runWithComponentRenderContext({ currentIntegration: 'react' }, async () => invoke('react'));

		expect(owned.value).toBe('inline');
		expect(invoke('react')).toBe('inline');
		expect(invoke(undefined)).toBe('inline');
	});

	test('uses the core interception contract for asynchronous foreign handoff', async () => {
		const component = (() => 'content') as unknown as TestContentEntryComponent;
		const page = () => 'inline';
		const result = await runWithComponentRenderContext(
			{
				currentIntegration: 'ecopages-jsx',
				foreignChildRuntime: {
					interceptForeignChild: async () => ({ kind: 'resolved', value: 'foreign-html' }),
				},
			},
			async () => invokeContentEntry('/app/content/entry.mdx', 'react', component, page, {}),
		);

		expect(result.value).toBe('foreign-html');
	});

	test('uses the sync interception fallback when no async method is provided', async () => {
		const component = (() => 'content') as unknown as TestContentEntryComponent;
		const page = () => 'inline';
		const result = await runWithComponentRenderContext(
			{
				currentIntegration: 'ecopages-jsx',
				foreignChildRuntime: {
					interceptForeignChildSync: () => ({ kind: 'resolved', value: 'foreign-html' }),
				},
			},
			async () => invokeContentEntry('/app/content/entry.mdx', 'react', component, page, {}),
		);

		expect(result.value).toBe('foreign-html');
	});

	test('defaults props when invoked without a props argument', async () => {
		const component = (() => 'content') as unknown as TestContentEntryComponent;
		const page = (props: Record<string, unknown>) => props;
		const interceptedProps: Record<string, unknown>[] = [];
		const result = await runWithComponentRenderContext(
			{
				currentIntegration: 'ecopages-jsx',
				foreignChildRuntime: {
					interceptForeignChild: async ({ props }) => {
						interceptedProps.push(props);
						return { kind: 'resolved', value: 'foreign-html' };
					},
				},
			},
			async () => invokeContentEntry('/app/content/entry.mdx', 'react', component, page),
		);

		expect(result.value).toBe('foreign-html');
		expect(interceptedProps).toEqual([{}]);
	});
});
