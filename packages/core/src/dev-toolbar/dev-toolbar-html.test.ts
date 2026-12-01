import fs from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HmrManager } from '../adapters/shared/hmr/hmr-manager.ts';
import { finalizeEcoPagesConfig } from '../config/assembly/finalize-config.ts';

const toolbarPackageDir = path.resolve(path.dirname(path.fromFileUrl(import.meta.url)), '../../../dev-toolbar');
const HMR_RUNTIME_IMPORT = "import '/_hmr_runtime.js'";
const DEV_TOOLBAR_RUNTIME_IMPORT = "import '/_dev_toolbar.js'";
const tempRoots: string[] = [];
const managers: HmrManager[] = [];

afterEach(() => {
	for (const manager of managers.splice(0)) {
		manager.stop();
	}
	for (const root of tempRoots.splice(0)) {
		fs.rmSync(root, { recursive: true, force: true });
	}
	vi.restoreAllMocks();
});

/** Creates a manager for an app whose `node_modules` holds the workspace Dev Toolbar package, or none. */
async function createManager(options: { toolbarPackage: string; installToolbar: boolean }): Promise<HmrManager> {
	const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-dev-client-runtimes-')));
	tempRoots.push(rootDir);
	if (options.installToolbar) {
		const scopeDir = path.join(rootDir, 'node_modules', '@ecopages');
		fs.mkdirSync(scopeDir, { recursive: true });
		fs.symlinkSync(toolbarPackageDir, path.join(scopeDir, 'dev-toolbar'), 'dir');
	}

	const appConfig = await finalizeEcoPagesConfig({ rootDir, devToolbar: { package: options.toolbarPackage } });
	const manager = new HmrManager({
		appConfig,
		bridge: { subscriberCount: 0, broadcast: () => {} } as never,
	});
	managers.push(manager);
	return manager;
}

async function injectIntoHtml(manager: HmrManager): Promise<string> {
	const response = await manager.injectDevClientRuntimes(
		new Response('<html><body></body></html>', { headers: { 'Content-Type': 'text/html' } }),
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
		);

		expect(await response.text()).toContain(
			`<head lang="en"><meta name="eco-vendor-graph" content="${manager.getVendorGraphVersion()}"><script type="importmap">{"imports":{"/assets/__eco_vendors__/":"/assets/__eco_vendors__@${manager.getVendorGraphVersion()}/"}}</script><script type="module">${HMR_RUNTIME_IMPORT};</script><script type="module">${DEV_TOOLBAR_RUNTIME_IMPORT};</script><script type="module" src="/page.js">`,
		);
	});

	it('loads the HMR runtime and then the Dev Toolbar runtime at the end of a page without a head', async () => {
		const manager = await createManager({ toolbarPackage: '@ecopages/dev-toolbar', installToolbar: true });
		manager.setEnabled(true);
		expect(await manager.ensureRuntimeReady()).toBe(true);

		const html = await injectIntoHtml(manager);

		expect(html).toContain(
			`<script type="module">${HMR_RUNTIME_IMPORT};</script><script type="module">${DEV_TOOLBAR_RUNTIME_IMPORT};</script></html>`,
		);
		expect(manager.tryHandleAssetRequest(new Request('http://localhost/_dev_toolbar.js'))?.status).toBe(200);
	});

	it('does not load the same runtime twice', async () => {
		const manager = await createManager({ toolbarPackage: '@ecopages/dev-toolbar', installToolbar: true });
		manager.setEnabled(true);
		await manager.ensureRuntimeReady();

		const once = await manager.injectDevClientRuntimes(new Response(await injectIntoHtml(manager)));

		expect((await once.text()).split(DEV_TOOLBAR_RUNTIME_IMPORT)).toHaveLength(2);
	});

	it('keeps the HMR runtime and leaves the Dev Toolbar runtime out when its package is not installed', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const manager = await createManager({ toolbarPackage: '@ecopages/missing-dev-toolbar', installToolbar: false });
		manager.setEnabled(true);
		await manager.ensureRuntimeReady();

		const html = await injectIntoHtml(manager);

		expect(html).toContain(HMR_RUNTIME_IMPORT);
		expect(html).not.toContain(DEV_TOOLBAR_RUNTIME_IMPORT);
		expect(manager.tryHandleAssetRequest(new Request('http://localhost/_dev_toolbar.js'))).toBeNull();
	});

	it('leaves a page alone while HMR is disabled', async () => {
		const manager = await createManager({ toolbarPackage: '@ecopages/dev-toolbar', installToolbar: true });

		expect(await injectIntoHtml(manager)).toBe('<html><body></body></html>');
	});
});
