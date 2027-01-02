import { defineServeIntegration } from '@ecopages/core/integration';
import { IntegrationPlugin } from '@ecopages/core/integration/build';

/** An Integration that compiles `extensions` as content and renders nothing. */
export function contentIntegration(extensions: readonly string[] = ['.mdx']): IntegrationPlugin {
	class ContentTestIntegration extends IntegrationPlugin {
		override contentExtensions(): readonly string[] {
			return extensions;
		}
	}

	return new ContentTestIntegration({
		serve: { module: 'test:content', options: {} },
		serveIntegration: defineServeIntegration({
			name: 'content-test',
			extensions: [...extensions],
			bundlesPageDependencies: false,
			acceptsParams: true,
			integrationDependencies: [],
			renderer: () => {
				throw new Error('The content test Integration renders nothing.');
			},
		}),
	});
}
