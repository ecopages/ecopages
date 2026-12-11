import { describe, expect, expectTypeOf, it } from 'vitest';
import { eco } from './eco.ts';
import type { RegisteredProcessor } from '../types/contracts.ts';
import type { GeneratedFileContext } from '../types/generated-file.ts';
import { isGeneratedFile } from '../types/generated-file.ts';

describe('eco.file()', () => {
	it('declares a Generated File core recognises', () => {
		const declared = eco.file({ content: () => 'x' });

		expect(isGeneratedFile(declared)).toBe(true);
		expect(isGeneratedFile({ content: () => 'x' })).toBe(false);
	});

	it.each([
		[{}, 'eco.file() needs a content function'],
		[{ content: 'x' }, 'eco.file() needs a content function'],
		[{ content: () => 'x', paths: [] }, 'eco.file() paths must be a function'],
	])('refuses %j', (options, message) => {
		expect(() => eco.file(options as never)).toThrow(message);
	});

	it('types content with build-time facts only, returning text, bytes or JSON', () => {
		expectTypeOf<keyof GeneratedFileContext>().toEqualTypeOf<'params' | 'appConfig'>();
		expectTypeOf<GeneratedFileContext['appConfig']['processors']>().toEqualTypeOf<
			ReadonlyMap<string, RegisteredProcessor>
		>();

		eco.file({ content: () => 'text' });
		eco.file({ content: async () => new Uint8Array([1]) });
		eco.file({ content: () => ({ pages: ['/a'], count: 1, draft: null }) });
		eco.file({ paths: async () => [{ params: { slug: 'a' } }], content: ({ params }) => String(params.slug) });

		// @ts-expect-error A Generated File never returns a Response: a static host keeps only bytes.
		eco.file({ content: () => new Response('x') });
		// @ts-expect-error Nor a Response from an async content function.
		eco.file({ content: async () => new Response('x') });
		// @ts-expect-error A Map would serialise to {}.
		eco.file({ content: () => new Map() });
		// @ts-expect-error There is no request at build time.
		eco.file({ content: ({ request }) => String(request) });
		// @ts-expect-error Nor a query.
		eco.file({ content: ({ query }) => String(query) });
	});
});
