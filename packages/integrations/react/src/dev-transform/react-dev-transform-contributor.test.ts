import { path } from '@ecopages/file-system/path';
import { describe, expect, it } from 'vitest';
import type { DefaultHmrContext } from '@ecopages/core/integration';
import { ReactDevTransformContributor } from './react-dev-transform-contributor.ts';
import { HmrPageMetadataCache } from '../hmr/page-metadata-cache.ts';
import { ReactHmrStrategy } from '../hmr/hmr-strategy.ts';
import type { ReactRouterAdapter } from '../contracts/router-adapter.ts';

function createStrategy(routerAdapter?: ReactRouterAdapter): ReactHmrStrategy {
	return new ReactHmrStrategy({
		routerAdapter,
		integrationOf: () => undefined,
		context: {
			getWatchedFiles: () => new Map(),
			getRegisteredEntrypoints: () => new Map(),
			getModuleUrl: () => '/assets/__eco_dev__/module.js',
			getSrcDir: () => '/tmp/src',
			isPageFile: () => false,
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
				'@ecopages/react/page-runtime',
				'@ecopages/react/island-bootstrap',
			]),
		);
		expect(resolveFrom).toContain(path.join('packages', 'integrations', 'react'));
	});

	it('declares the bootstrap of a router adapter, which no scanned module imports', () => {
		const router: ReactRouterAdapter = { name: 'test-router', bootstrap: '@test/router/page-bootstrap' };

		const withRouter = new ReactDevTransformContributor({ strategy: createStrategy(router) }).getVendorEntries();
		const withoutRouter = new ReactDevTransformContributor({ strategy: createStrategy() }).getVendorEntries();

		expect(withRouter.specifiers).toContain('@test/router/page-bootstrap');
		expect(withoutRouter.specifiers).not.toContain('@test/router/page-bootstrap');
	});
});
