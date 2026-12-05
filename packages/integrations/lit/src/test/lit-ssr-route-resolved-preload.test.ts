import { rm } from 'node:fs/promises';
import { path } from '@ecopages/file-system/path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { eco, type EcoComponent, type HtmlTemplateProps } from '@ecopages/core';
import { createTestAppConfig } from '@ecopages/testing';
import { attachDevServerGraph } from '../../../../core/src/build/server/dev-server-graph.test-helpers.ts';
import { createFixtureScriptsApp } from './fixture-scripts-app.test-helpers.ts';
import { LitPlugin } from '../lit.plugin.ts';
import { ensureLitDomShim } from '../dom-shim.ts';
import { LitRenderer } from '../lit-renderer.ts';

ensureLitDomShim();

const APP = createFixtureScriptsApp('lit-ssr-route-resolved-preload-');
const FIXTURES_DIR = APP.fixturesDir;

afterAll(() => APP.remove());

const HtmlTemplate: EcoComponent<HtmlTemplateProps> = async ({ children }) => `<html><body>${children}</body></html>`;

class TestLitRenderer extends LitRenderer {
	protected override async getHtmlTemplate(): Promise<EcoComponent<HtmlTemplateProps>> {
		return HtmlTemplate;
	}
}

const tempDirs: string[] = [];

/** Builds a renderer with a work directory of its own, so each test builds its own dev server graph. */
async function createRenderer(): Promise<TestLitRenderer> {
	const workDir = APP.createWorkDir();
	tempDirs.push(workDir);
	const appConfig = await createTestAppConfig({ rootDir: APP.rootDir, workDir, integrations: [new LitPlugin()] });
	await attachDevServerGraph(appConfig);

	return new TestLitRenderer({
		appConfig,
		assetProcessingService: { processDependencies: vi.fn(async () => []) } as never,
		resolvedIntegrationDependencies: [],
	});
}

afterEach(async () => {
	for (const dir of tempDirs.splice(0)) {
		await rm(dir, { recursive: true, force: true });
	}
});

describe('Lit SSR preload of route-resolved dependency roots', () => {
	it('keeps elements registered by a route-resolved root when the page is rendered', async () => {
		const renderer = await createRenderer();
		const Page = (() => '<lit-ssr-route-root count="3"></lit-ssr-route-root>') as unknown as EcoComponent<object>;
		const dependencyRoot = eco.component<object, string>({
			integration: 'lit',
			identity: { id: 'lit-ssr-route-root', file: path.join(FIXTURES_DIR, 'root.lit.ts'), integration: 'lit' },
			dependencies: {
				scripts: [{ src: './ssr-route-root.script.ts', lazy: { 'on:interaction': 'click' }, ssr: true }],
			},
			render: () => '<article></article>',
		}) as EcoComponent<object>;

		const body = await renderer.render({
			params: {},
			query: {},
			props: {},
			file: '/app/pages/index.lit.ts',
			resolvedDependencies: [],
			pageDependencyComponents: [dependencyRoot],
			metadata: { title: 'Page', description: 'Page' },
			Page,
			HtmlTemplate,
		});
		const html = await new Response(body as BodyInit).text();

		expect(html).toContain('<template shadowrootmode="open">');
		expect(html).toContain('data-ssr-route-root');
		expect(html).toContain('<!--lit-part-->3<!--/lit-part-->');
	});
});
