import { path } from '@ecopages/file-system/path';
import { describe, expect, it } from 'vitest';
import type { DefaultHmrContext } from '@ecopages/core/integration';
import { ReactDevTransformContributor } from './react-dev-transform-contributor.ts';
import { HmrPageMetadataCache } from '../hmr/page-metadata-cache.ts';
import { ReactHmrStrategy } from '../hmr/hmr-strategy.ts';
import type { ReactRouterAdapter } from '../contracts/router-adapter.ts';

function createStrategy(
	routerAdapter?: ReactRouterAdapter,
	options: Partial<ConstructorParameters<typeof ReactHmrStrategy>[0]> = {},
	isPageFile: (filePath: string) => boolean = () => false,
): ReactHmrStrategy {
	return new ReactHmrStrategy({
		...options,
		routerAdapter,
		integrationOf: () => undefined,
		context: {
			getWatchedFiles: () => new Map(),
			getRegisteredEntrypoints: () => new Map(),
			getSrcDir: () => '/tmp/src',
			isPageFile,
			isLayoutFile: () => false,
			getEntrypointDependencyGraph: () => ({
				supportsSelectiveInvalidation: () => true,
				getDependencyEntrypoints: () => new Set(),
				setEntrypointDependencies: () => {},
				clearEntrypointDependencies: () => {},
				reset: () => {},
			}),
			importServerModule: async () => ({}),
		} as DefaultHmrContext,
		pageMetadataCache: new HmrPageMetadataCache(),
	});
}

describe('ReactDevTransformContributor', () => {
	it('supplies the client-graph boundary as a vendor bundle plugin', async () => {
		const contributor = new ReactDevTransformContributor({ strategy: createStrategy() });

		const vendorPlugins = await contributor.getVendorBundlePlugins();
		expect(vendorPlugins.length).toBeGreaterThan(0);
		expect(vendorPlugins.some((plugin) => plugin.name?.includes('client-graph'))).toBe(true);
	});

	it('declares the packages the static bootstraps and Page modules import, resolved from this package', () => {
		const contributor = new ReactDevTransformContributor({ strategy: createStrategy() });

		const { resolveFrom, specifiers } = contributor.getVendorEntries();

		expect(specifiers).toEqual(
			expect.arrayContaining([
				'react',
				'react/jsx-runtime',
				'react-dom/client',
				'@ecopages/react/page-bootstrap',
				'@ecopages/react/island-bootstrap',
			]),
		);
		expect(resolveFrom).toContain(path.join('packages', 'integrations', 'react'));
	});

	it('claims the Pages React renders, MDX included, as Pages the browser loads, and no other Page', () => {
		const contributor = new ReactDevTransformContributor({
			strategy: createStrategy(
				undefined,
				{
					ownedTemplateExtensions: ['.tsx'],
					allTemplateExtensions: ['.tsx', '.kita.tsx'],
					getMdxLoaderPlugin: () => ({ name: 'mdx-loader', setup: () => {} }),
				},
				() => true,
			),
		});

		expect(contributor.isBrowserPage('/tmp/src/pages/index.tsx')).toBe(true);
		expect(contributor.isBrowserPage('/tmp/src/pages/post.mdx')).toBe(true);
		expect(contributor.isBrowserPage('/tmp/src/pages/about.kita.tsx')).toBe(false);
		expect(contributor.isBrowserPage('/tmp/src/pages/legacy.html')).toBe(false);
	});

	it('claims no MDX Page when React has no MDX loader', () => {
		const contributor = new ReactDevTransformContributor({
			strategy: createStrategy(undefined, {}, () => true),
		});

		expect(contributor.isBrowserPage('/tmp/src/pages/post.mdx')).toBe(false);
	});

	it('declares the bootstrap of a router adapter, which no scanned module imports', () => {
		const router: ReactRouterAdapter = { name: 'test-router', bootstrap: '@test/router/page-bootstrap' };

		const withRouter = new ReactDevTransformContributor({ strategy: createStrategy(router) }).getVendorEntries();
		const withoutRouter = new ReactDevTransformContributor({ strategy: createStrategy() }).getVendorEntries();

		expect(withRouter.specifiers).toContain('@test/router/page-bootstrap');
		expect(withoutRouter.specifiers).not.toContain('@test/router/page-bootstrap');
	});
});
