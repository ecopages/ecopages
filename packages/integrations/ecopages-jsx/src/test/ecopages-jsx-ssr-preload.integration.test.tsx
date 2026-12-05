/** @jsxImportSource @ecopages/jsx */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { describe, expect, it, vi } from 'vitest';
import { eco, type EcoComponent, type HtmlTemplateProps } from '@ecopages/core';
import { createMarkupNodeLike, type JsxCustomElementAttributes, type JsxRenderable } from '@ecopages/jsx';
import { installLightDomShim } from '@ecopages/radiant/server/light-dom-shim';
import { createStringMarkupIntegration, createTestAppConfig } from '@ecopages/testing';
import { requireAppRuntime } from '@ecopages/core/integration';
import {
	CUSTOM_ELEMENT_SSR_PRELOAD_CACHE_SCOPES,
	invalidateCustomElementScriptPreload,
} from '@ecopages/core/integration';
import { createEcopagesJsxRenderer } from '../ecopages-jsx-renderer.ts';
import { EcopagesJsxPlugin } from '../ecopages-jsx.plugin.ts';

declare module '@ecopages/jsx' {
	interface JsxCustomIntrinsicElements {
		'ecopages-jsx-ssr-preload-radiant-host': JsxCustomElementAttributes<HTMLElement>;
	}
}

const RADIANT_HOST_SCRIPT = path.fromFileUrl(
	new URL('./fixtures/ssr-preload-radiant-host.script.tsx', import.meta.url),
);

const Config = await createTestAppConfig({
	integrations: [createStringMarkupIntegration(), new EcopagesJsxPlugin()],
});

const HtmlTemplate = ({ children }: { children: JsxRenderable }) => (
	<html>
		<body>
			<main>{children}</main>
		</body>
	</html>
);

class TestEcopagesJsxRenderer extends createEcopagesJsxRenderer({ radiantSsrEnabled: true }) {
	protected override async getHtmlTemplate(): Promise<EcoComponent<HtmlTemplateProps>> {
		return HtmlTemplate as unknown as EcoComponent<HtmlTemplateProps>;
	}

	protected override async resolveDependencies(): Promise<[]> {
		return [];
	}
}

describe('Ecopages JSX SSR script preload integration', () => {
	it('server-renders a RadiantElement registered from a tsx script the app module loader imports', async () => {
		invalidateCustomElementScriptPreload(
			requireAppRuntime(Config).customElementSsrPreloadScopes,
			RADIANT_HOST_SCRIPT,
			CUSTOM_ELEMENT_SSR_PRELOAD_CACHE_SCOPES.ecopagesJsx,
		);
		installLightDomShim();
		const hostFile = path.join(path.dirname(RADIANT_HOST_SCRIPT), 'host.tsx');
		const appConfig = await createTestAppConfig({ integrations: [new EcopagesJsxPlugin()] });
		const imported: string[] = [];
		const { sourceKeys } = requireAppRuntime(appConfig);
		requireAppRuntime(appConfig).moduleLoader = {
			async importModule(): Promise<never> {
				throw new Error('Core imports an ssr script by its source key.');
			},
			async importSourceModule<T = unknown>(sourceKey: string): Promise<T> {
				imported.push(sourceKey);
				return (await import(path.toFileUrl(sourceKeys.resolve(sourceKey)).href)) as T;
			},
		};
		const Host = eco.component<{}, JsxRenderable>({
			integration: 'ecopages-jsx',
			identity: { id: 'ssr-preload-radiant-host', file: hostFile, integration: 'ecopages-jsx' },
			dependencies: {
				scripts: [{ src: `./${path.basename(RADIANT_HOST_SCRIPT)}`, ssr: true }],
			},
			render: () => <ecopages-jsx-ssr-preload-radiant-host />,
		});

		const renderer = new TestEcopagesJsxRenderer({
			appConfig,
			assetProcessingService: {
				processDependencies: vi.fn(async () => []),
			} as never,
			resolvedIntegrationDependencies: [],
		});

		const result = await renderer.renderComponent({
			component: Host,
			props: {},
		});

		expect(imported).toEqual([sourceKeys.key(RADIANT_HOST_SCRIPT)]);
		expect(result.html).toContain('data-ssr-preload-radiant-host="true">1</span>');
		expect(result.html).toContain('data-hydration');
		expect(result.html).toContain('data-hydration-key="label"');
	});

	it('does not register Radiant hosts when dependencies.scripts omit ssr true', async () => {
		installLightDomShim();
		const noSsrTag = 'ecopages-jsx-ssr-preload-host-no-ssr';
		const tempDir = await mkdtemp(path.join(tmpdir(), 'ecopages-jsx-ssr-preload-host-'));
		const hostFile = path.join(tempDir, 'host.tsx');
		const scriptFile = path.join(tempDir, 'ssr-preload-host.script.mjs');

		try {
			await writeFile(
				scriptFile,
				[
					`class SsrPreloadHost extends HTMLElement {`,
					'\trenderHostToString() {',
					`\t\treturn '<${noSsrTag}><span data-ssr-preload-host-marker="true">registered</span></${noSsrTag}>';`,
					'\t}',
					'}',
					`customElements.define('${noSsrTag}', SsrPreloadHost);`,
				].join('\n'),
			);

			const Host = eco.component<{}, JsxRenderable>({
				integration: 'ecopages-jsx',
				identity: { id: 'ssr-preload-host', file: hostFile, integration: 'ecopages-jsx' },
				dependencies: {
					scripts: [{ src: './ssr-preload-host.script.mjs' }],
				},
				render: () => createMarkupNodeLike(`<${noSsrTag} data-ssr-preload-host-marker="probe"></${noSsrTag}>`),
			});

			const renderer = new TestEcopagesJsxRenderer({
				appConfig: await createTestAppConfig({
					rootDir: tempDir,
					integrations: [createStringMarkupIntegration(), new EcopagesJsxPlugin()],
				}),
				assetProcessingService: {
					processDependencies: vi.fn(async () => []),
				} as never,
				resolvedIntegrationDependencies: [],
			});

			const result = await renderer.renderComponent({
				component: Host,
				props: {},
			});

			expect(result.html).not.toContain('data-ssr-preload-host-marker="true"');
		} finally {
			await rm(tempDir, { recursive: true, force: true });
		}
	});
});
