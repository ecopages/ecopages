import { describe, expectTypeOf, it } from 'vitest';
import type { ApiHandler, EcoComponentDependencies, HtmlOptions, MiddlewareList, RouteOptions } from './index.ts';

type EcoComponentScriptEntry = Exclude<NonNullable<EcoComponentDependencies['scripts']>[number], string>;

describe('@ecopages/core root public types', () => {
	it('types the middleware list of a handler and of route options as one MiddlewareList', () => {
		expectTypeOf<ApiHandler<string, Request, unknown>['middleware']>().toEqualTypeOf<MiddlewareList | undefined>();
		expectTypeOf<RouteOptions['middleware']>().toEqualTypeOf<MiddlewareList | undefined>();
	});

	it('types the children and headContent of an eco.html() shell with its element type', () => {
		type ShellElement = { kind: 'shell-element' };
		type ShellProps = Parameters<HtmlOptions<ShellElement>['render']>[0];

		expectTypeOf<ShellProps['children']>().toEqualTypeOf<ShellElement>();
		expectTypeOf<ShellProps['headContent']>().toEqualTypeOf<ShellElement | undefined>();
	});
});

describe('EcoComponentScriptEntry', () => {
	it('is either a file entry or an authored inline script, never both', () => {
		const file: EcoComponentScriptEntry = { src: './a.script.ts', lazy: { 'on:idle': true }, ssr: true };
		const inline: EcoComponentScriptEntry = { content: 'run()', attributes: { id: 'init' } };
		// @ts-expect-error an entry needs src or content
		const empty: EcoComponentScriptEntry = {};
		// @ts-expect-error content and src exclude each other
		const both: EcoComponentScriptEntry = { src: './a.script.ts', content: 'run()' };
		// @ts-expect-error an inline script cannot be lazy
		const lazy: EcoComponentScriptEntry = { content: 'run()', lazy: { 'on:idle': true } };

		expectTypeOf([file, inline, empty, both, lazy]).not.toBeAny();
	});
});
