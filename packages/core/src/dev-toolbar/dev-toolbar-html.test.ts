import fs from 'node:fs';
import { path } from '@ecopages/file-system/path';
import { describe, expect, it, vi } from 'vitest';
import type { HmrManager } from '../adapters/shared/hmr/hmr-manager.ts';
import { createTempRoot, startHmrManager } from '../adapters/shared/hmr/hmr-manager.test-helpers.ts';
import { finalizeEcoPagesConfig } from '../config/assembly/finalize-config.ts';

const toolbarPackageDir = path.resolve(path.dirname(path.fromFileUrl(import.meta.url)), '../../../dev-toolbar');
/** The import of the HMR client, which loads from the browser-first vendor graph. */
const HMR_CLIENT_SCRIPT = String.raw`<script type="module" src="/assets/vendors/[\w.-]*hmr-runtime\.[0-9a-f]+\.js\?g=[\w.]+" blocking="render" data-eco-dev></script>`;
const DEV_TOOLBAR_RUNTIME_SCRIPT = String.raw`<script type="module" src="/assets/vendors/ecopages-dev-toolbar\.[0-9a-f]+\.js\?g=[\w.]+" blocking="render" data-eco-dev></script>`;
/** The meta and the recovery script, which come before the runtimes. */
const DEV_DOCUMENT_PREAMBLE = (version: string) =>
	String.raw`<meta name="eco-browser-build" content="${version}" data-eco-dev><meta name="eco-dev-change" content="0" data-eco-dev><script data-eco-script-id="eco-dev-recovery" data-eco-dev>(?:(?!</script>)[\s\S])*</script>`;
/** Creates a manager for an app whose `node_modules` holds the workspace Dev Toolbar package, or none. */
async function createManager(options: { toolbarPackage: string; installToolbar: boolean }): Promise<HmrManager> {
	const rootDir = createTempRoot('ecopages-dev-client-runtimes');
	if (options.installToolbar) {
		const scopeDir = path.join(rootDir, 'node_modules', '@ecopages');
		fs.mkdirSync(scopeDir, { recursive: true });
		fs.symlinkSync(toolbarPackageDir, path.join(scopeDir, 'dev-toolbar'), 'junction');
	}

	const appConfig = await finalizeEcoPagesConfig({ rootDir, devToolbar: { package: options.toolbarPackage } });
	return startHmrManager(appConfig).manager;
}

async function injectIntoHtml(manager: HmrManager): Promise<string> {
	const response = await manager.injectDevClientRuntimes(
		new Response('<html><body></body></html>', { headers: { 'Content-Type': 'text/html' } }),
		0,
	);
	return await response.text();
}

describe('dev client runtimes', () => {
	it('loads the runtimes at the start of the head, before the page scripts', async () => {
		const manager = await createManager({ toolbarPackage: '@ecopages/dev-toolbar', installToolbar: true });
		manager.setEnabled(true);
		await manager.ensureRuntimeReady();

		const response = await manager.injectDevClientRuntimes(
			new Response(
				'<html><head lang="en"><script type="module" src="/page.js"></script></head><body></body></html>',
			),
			0,
		);

		expect(await response.text()).toMatch(
			new RegExp(
				`<head lang="en">${DEV_DOCUMENT_PREAMBLE(manager.getBrowserBuildId())}${HMR_CLIENT_SCRIPT}${DEV_TOOLBAR_RUNTIME_SCRIPT}<script type="module" src="/page.js">`,
			),
		);
	});

	it('loads the HMR client and then the Dev Toolbar runtime at the end of a page without a head', async () => {
		const manager = await createManager({ toolbarPackage: '@ecopages/dev-toolbar', installToolbar: true });
		manager.setEnabled(true);
		expect(await manager.ensureRuntimeReady()).toBe(true);

		const html = await injectIntoHtml(manager);

		expect(html).toMatch(
			new RegExp(
				`${DEV_DOCUMENT_PREAMBLE(manager.getBrowserBuildId())}${HMR_CLIENT_SCRIPT}${DEV_TOOLBAR_RUNTIME_SCRIPT}</html>`,
			),
		);
		const toolbarUrl = html.match(/src="(\/assets\/vendors\/ecopages-dev-toolbar\.[^"]+)"/u)?.[1];
		const response = await manager.tryHandleDevClientRequest(new Request(`http://localhost${toolbarUrl}`));
		expect(response?.status).toBe(200);
	});

	it('does not load the same runtime twice', async () => {
		const manager = await createManager({ toolbarPackage: '@ecopages/dev-toolbar', installToolbar: true });
		manager.setEnabled(true);
		await manager.ensureRuntimeReady();

		const once = await manager.injectDevClientRuntimes(new Response(await injectIntoHtml(manager)), 0);

		const document = await once.text();
		expect(document.match(new RegExp(DEV_TOOLBAR_RUNTIME_SCRIPT, 'gu'))).toHaveLength(1);
		expect(document.match(/<meta name="eco-browser-build"/gu)).toHaveLength(1);
	});

	it('keeps the HMR client and leaves the Dev Toolbar runtime out when its package is not installed', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const manager = await createManager({ toolbarPackage: '@ecopages/missing-dev-toolbar', installToolbar: false });
		manager.setEnabled(true);
		await manager.ensureRuntimeReady();

		const html = await injectIntoHtml(manager);

		expect(html).toMatch(new RegExp(HMR_CLIENT_SCRIPT));
		expect(html.match(/<script type="module" /gu)).toHaveLength(1);
	});

	it('leaves a page alone while HMR is disabled', async () => {
		const manager = await createManager({ toolbarPackage: '@ecopages/dev-toolbar', installToolbar: true });

		expect(await injectIntoHtml(manager)).toBe('<html><body></body></html>');
	});
});
