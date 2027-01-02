import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import { DEFAULT_ECOPAGES_WORK_DIR } from '../constants.ts';
import { createSourceKeysRuntime } from '../__fixtures__/runtime/source-keys-runtime.ts';

export const createMockConfig = (overrides: Partial<EcoPagesAppConfig> = {}): EcoPagesAppConfig => {
	const integrations = (overrides.integrations ?? []).map((integration) => ({
		...integration,
		setup: integration.setup ?? (async () => {}),
		teardown: integration.teardown ?? (async () => {}),
		refreshResolvedIntegrationDependencies: integration.refreshResolvedIntegrationDependencies ?? (async () => {}),
	}));
	return {
		rootDir: '/test/project',
		baseUrl: 'http://localhost:3000',
		basePath: '',
		distDir: 'dist',
		workDir: DEFAULT_ECOPAGES_WORK_DIR,
		srcDir: 'src',
		defaultMetadata: {
			title: 'Test',
			description: 'Test site',
		},
		robotsTxt: {
			preferences: {
				'*': ['/admin', '/private'],
				Googlebot: ['/no-google'],
			},
		},
		sitemap: {
			enabled: false,
			fileName: 'sitemap.xml',
			extraUrls: [],
			exclude: [],
		},
		absolutePaths: {
			distDir: '/test/project/dist/client',
			workDir: '/test/project/.eco',
		} as EcoPagesAppConfig['absolutePaths'],
		processors: new Map(),
		build: { standalone: false, output: 'auto', inlineStylesheets: 'auto' },
		...overrides,
		integrations,
		appRuntime:
			overrides.appRuntime ??
			({
				integrationActivations: new Map(),
				globalScriptResolution: 'browser-build',
				...createSourceKeysRuntime(overrides.rootDir ?? '/test/project'),
			} as unknown as EcoPagesAppConfig['appRuntime']),
	} as unknown as EcoPagesAppConfig;
};
