import { describe, expect, it } from 'vitest';
import { StringMarkupRenderer } from '../route-renderer/orchestration/string-markup-renderer.ts';
import type { ServeIntegration } from './integration-plugin.ts';
import { defineIntegration, defineServeIntegration } from './define-integration.ts';

class ExampleRenderer extends StringMarkupRenderer {
	name = 'example';
}

type ExampleOptions = { extensions?: string[] };

const createServeIntegration = (options: ExampleOptions = {}): ServeIntegration =>
	defineServeIntegration({
		name: 'example',
		extensions: options.extensions ?? ['.example'],
		renderer: (base) => new ExampleRenderer(base),
		bundlesPageDependencies: false,
		acceptsParams: true,
		integrationDependencies: [],
	});

describe('defineServeIntegration', () => {
	it('returns the definition it is given', () => {
		const definition: ServeIntegration = {
			name: 'example',
			extensions: ['.example'],
			renderer: (base) => new ExampleRenderer(base),
			bundlesPageDependencies: false,
			acceptsParams: true,
			integrationDependencies: [],
		};

		expect(defineServeIntegration(definition)).toBe(definition);
	});
});

describe('defineIntegration', () => {
	const examplePlugin = defineIntegration({
		module: '@example/integration/serve',
		createServeIntegration,
		jsxImportSource: '@example/jsx',
	});

	it('declares the serve module and passes its options as JSON', () => {
		const plugin = examplePlugin({ extensions: ['.example', '.ex'] });

		expect(plugin.serve.module).toBe('@example/integration/serve');
		expect(JSON.parse(JSON.stringify(plugin.serve.options))).toEqual({ extensions: ['.example', '.ex'] });
		expect(plugin.extensions).toEqual(['.example', '.ex']);
		expect(plugin.jsxImportSource).toBe('@example/jsx');
	});

	it('declares empty options when the factory gets none, and composes the serve half with its defaults', () => {
		const plugin = examplePlugin();

		expect(plugin.serve.options).toEqual({});
		expect(plugin.name).toBe('example');
		expect(plugin.extensions).toEqual(['.example']);
	});
});
