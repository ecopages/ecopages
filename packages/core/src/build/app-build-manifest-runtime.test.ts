import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { expect, onTestFinished, test, vi } from 'vitest';
import { finalizeEcoPagesConfig } from '../config/assembly/finalize-config.ts';
import type { GlobalScriptResolution } from '../config/assembly/app-runtime.ts';
import { HtmlPagesPlugin } from '../html-pages/html-pages.plugin.ts';
import { InliningProcessor } from '../__fixtures__/stylesheets/inlining-processor.ts';
import {
	ensureIntegrationRuntimeReady,
	resolveIntegrationDependencies,
	setupAppRuntimeIntegrations,
	setupAppRuntimePlugins,
	teardownAppRuntimeIntegrations,
} from './app-build-manifest-runtime.ts';

async function createApp(globalScriptResolution?: GlobalScriptResolution) {
	const integration = new HtmlPagesPlugin();
	const events: string[] = [];
	vi.spyOn(integration, 'setup').mockImplementation(async () => {
		events.push('setup');
	});
	vi.spyOn(integration, 'refreshResolvedIntegrationDependencies').mockImplementation(async () => {
		events.push('resolve');
	});
	const appConfig = await finalizeEcoPagesConfig(
		{ rootDir: '/project', integrations: [integration] },
		{ globalScriptResolution },
	);
	return { appConfig, integration, events };
}

test('activation resolves global scripts once, after setup, however many callers join it', async () => {
	const { appConfig, integration, events } = await createApp();

	await Promise.all([
		setupAppRuntimeIntegrations({ appConfig }),
		ensureIntegrationRuntimeReady({ appConfig, integrationName: integration.name }),
	]);
	await ensureIntegrationRuntimeReady({ appConfig, integrationName: integration.name });

	expect(events).toEqual(['setup', 'resolve']);
});

test('an Integration that finishes setup makes the dev server compile its browser modules again', async () => {
	const { appConfig, integration } = await createApp();
	const invalidateCompiledModules = vi.fn();
	appConfig.appRuntime!.build!.hmr = { invalidateCompiledModules } as unknown as NonNullable<
		NonNullable<NonNullable<typeof appConfig.appRuntime>['build']>['hmr']
	>;

	await ensureIntegrationRuntimeReady({ appConfig, integrationName: integration.name });

	expect(invalidateCompiledModules).toHaveBeenCalledOnce();
});

test('a browser-build runtime leaves global scripts to resolveIntegrationDependencies, whichever caller activates first', async () => {
	const { appConfig, integration, events } = await createApp('browser-build');

	await ensureIntegrationRuntimeReady({ appConfig, integrationName: integration.name });
	await setupAppRuntimeIntegrations({ appConfig });
	expect(events).toEqual(['setup']);

	await resolveIntegrationDependencies({ appConfig });
	expect(events).toEqual(['setup', 'resolve']);
});

test('the runtime resolves at activation unless the process runs a production export', async () => {
	vi.stubEnv('ECOPAGES_MODE', undefined);
	expect((await createApp()).appConfig.appRuntime?.globalScriptResolution).toBe('activation');
	vi.stubEnv('ECOPAGES_MODE', 'build');
	expect((await createApp()).appConfig.appRuntime?.globalScriptResolution).toBe('browser-build');
});

test('resolveIntegrationDependencies rejects a runtime that resolves at activation', async () => {
	const { appConfig, events } = await createApp('activation');

	await expect(resolveIntegrationDependencies({ appConfig })).rejects.toThrow(/'browser-build'/);
	expect(events).toEqual([]);
});

test('an activation after the browser build resolves global scripts again, as an app.fetch() after a build needs', async () => {
	const { appConfig, integration, events } = await createApp('browser-build');

	await ensureIntegrationRuntimeReady({ appConfig, integrationName: integration.name });
	await resolveIntegrationDependencies({ appConfig });
	await teardownAppRuntimeIntegrations({ appConfig });
	events.length = 0;

	await ensureIntegrationRuntimeReady({ appConfig, integrationName: integration.name });

	expect(events).toEqual(['setup', 'resolve']);
});

test('the global script of an Integration is back in its resolved list when it activates after the build', async () => {
	const { testIntegration } = await import('../__fixtures__/test-integration.ts');
	const { IntegrationRenderer } = await import('../route-renderer/orchestration/integration-renderer.ts');
	const { AssetProcessingService } = await import('../assets/asset-processing-service/asset-processing.service.ts');
	class Renderer extends IntegrationRenderer {
		declare name: string;
		override async render() {
			return '';
		}
	}
	const script = { kind: 'script' as const, content: 'globalThis.x = 1;', inline: true };
	vi.spyOn(AssetProcessingService.prototype, 'processDependencies').mockResolvedValue([script]);
	const plugin = testIntegration({ name: 'global-script', extensions: ['.gs'], renderer: Renderer });
	const appConfig = await finalizeEcoPagesConfig(
		{ rootDir: '/project', integrations: [plugin] },
		{ globalScriptResolution: 'browser-build' },
	);

	await setupAppRuntimeIntegrations({ appConfig });
	await resolveIntegrationDependencies({ appConfig });
	await teardownAppRuntimeIntegrations({ appConfig });
	expect(plugin.getResolvedIntegrationDependencies()).toEqual([script]);

	await setupAppRuntimeIntegrations({ appConfig });
	expect(plugin.getResolvedIntegrationDependencies()).toEqual([script]);
});

test('a Processor that appends a path to devPrewarmPaths from setup() leaves it in the list core prewarms', async () => {
	class PrewarmingProcessor extends InliningProcessor {
		override async setup(): Promise<void> {
			this.context!.config.devPrewarmPaths!.push('/owned-by-processor');
		}
	}
	const rootDir = mkdtempSync(path.join(tmpdir(), 'devprewarm-'));
	onTestFinished(() => rmSync(rootDir, { recursive: true, force: true }));
	const appConfig = await finalizeEcoPagesConfig({
		rootDir,
		devPrewarmPaths: ['/'],
		processors: [new PrewarmingProcessor({ name: 'prewarming', capabilities: [] })],
	});

	await setupAppRuntimePlugins({ appConfig });

	expect(appConfig.devPrewarmPaths).toEqual(['/', '/owned-by-processor']);
});
