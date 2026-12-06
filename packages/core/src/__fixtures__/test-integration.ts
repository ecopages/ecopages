import {
	IntegrationPlugin,
	type IntegrationPluginConfig,
	type IntegrationRendererBase,
	type ServeIntegration,
} from '../plugins/integration-plugin.ts';
import type { IntegrationRenderer } from '../route-renderer/orchestration/integration-renderer.ts';
import { StringMarkupRenderer } from '../route-renderer/orchestration/string-markup-renderer.ts';
import type { EcoPagesElement } from '../types/contracts.ts';

/** A test Integration: its name, extensions and renderer class, plus any other serve half field. */
export type TestIntegrationDefinition<C = EcoPagesElement> = Pick<ServeIntegration<C>, 'name' | 'extensions'> &
	Partial<Omit<ServeIntegration<C>, 'name' | 'extensions' | 'renderer'>> & {
		renderer: new (base: IntegrationRendererBase) => IntegrationRenderer<C>;
		jsxImportSource?: string;
	};

/** The build Integration config of a test Integration, with core's defaults for the serve half fields it omits. */
export function testIntegrationConfig<C = EcoPagesElement>(
	definition: TestIntegrationDefinition<C>,
): IntegrationPluginConfig<C> {
	const { renderer: Renderer, jsxImportSource, ...serveIntegration } = definition;
	return {
		serve: { module: `test:${definition.name}`, options: {} },
		serveIntegration: {
			bundlesPageDependencies: false,
			acceptsParams: true,
			integrationDependencies: [],
			...serveIntegration,
			renderer: (base) => new Renderer(base),
		},
		jsxImportSource,
	};
}

export class TestIntegrationPlugin<C = EcoPagesElement> extends IntegrationPlugin<C> {}

/** A renderer for tests that render no Page. */
export class TestStringRenderer extends StringMarkupRenderer {
	name = 'test';
}

export function testIntegration<C = EcoPagesElement>(
	definition: TestIntegrationDefinition<C>,
): TestIntegrationPlugin<C> {
	return new TestIntegrationPlugin(testIntegrationConfig(definition));
}
