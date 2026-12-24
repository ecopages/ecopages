import assert from 'node:assert/strict';
import fs from 'node:fs';
import { path } from '@ecopages/file-system/path';
import { test, vi } from 'vitest';
import { BrowserBundleService } from '../../../assets/browser-bundle.service.ts';
import { createTempRoot, startHmrManagerAt, writeSourceFile } from './hmr-manager.test-helpers.ts';
import {
	DevTransformVendorRegistry,
	VendorGraphUnsettledError,
} from '../../../dev/transform-server/dev-transform-vendor-registry.ts';
import { StaleDocumentError } from '../../../hmr/dev-client-runtime.ts';

/**
 * Covers the concrete manager's runtime failure and missing-file policy.
 */

test('HmrManager serves the cause of a failed HMR client build, stays enabled, and recovers once it builds', async () => {
	let now = 1_000_000;
	const { manager, broadcasts } = await startHmrManagerAt(
		createTempRoot('ecopages-hmr-runtime-failure'),
		0,
		() => now,
	);
	manager.setEnabled(true);
	const entrypoints: string[] = [];
	const bundle = vi.spyOn(BrowserBundleService.prototype, 'bundle').mockImplementation(async (options) => {
		entrypoints.push(...Object.values(options.entrypoints));
		throw new Error('Unexpected end of JSON input');
	});
	const html = () =>
		new Response('<!DOCTYPE html><html><head><title>Page</title></head><body></body></html>', {
			headers: { 'Content-Type': 'text/html' },
		});

	assert.equal(await manager.ensureRuntimeReady(), false);
	await assert.rejects(
		() => manager.injectDevClientRuntimes(html(), 0),
		/Failed to build the HMR client: .*Unexpected end of JSON/u,
	);
	const replayed: string[] = [];
	manager.sendPendingBuildErrors({ send: (payload) => replayed.push(payload) });

	assert.equal(manager.isEnabled(), true);
	assert.ok(entrypoints.includes(path.fromFileUrl(import.meta.resolve('@ecopages/core/hmr/client/hmr-runtime'))));
	assert.equal(replayed.length, 1);
	assert.match(replayed[0]!, /Failed to build the HMR client/u);

	bundle.mockRestore();
	await assert.rejects(() => manager.injectDevClientRuntimes(html(), 0), /Failed to build the HMR client/u);

	now += 2_000;
	const recovered = await (await manager.injectDevClientRuntimes(html(), 0)).text();
	const afterRecovery: string[] = [];
	manager.sendPendingBuildErrors({ send: (payload) => afterRecovery.push(payload) });

	assert.match(recovered, /<script type="module" src="[^"]*hmr-runtime[^"]*"/u);
	assert.deepEqual(afterRecovery, []);
	assert.ok(broadcasts.some((event) => event.type === 'error'));
});

test('HmrManager refuses a document whose HMR client resets kept from settling as stale, not as a failed build', async () => {
	const { manager, broadcasts } = await startHmrManagerAt(createTempRoot('ecopages-hmr-runtime-unsettled'));
	manager.setEnabled(true);
	vi.spyOn(DevTransformVendorRegistry.prototype, 'resolveVendorImport').mockRejectedValue(
		new VendorGraphUnsettledError(),
	);

	await assert.rejects(
		() => manager.injectDevClientRuntimes(new Response('<html><head></head></html>'), 0),
		StaleDocumentError,
	);
	const replayed: string[] = [];
	manager.sendPendingBuildErrors({ send: (payload) => replayed.push(payload) });

	assert.deepEqual(replayed, []);
	assert.ok(!broadcasts.some((event) => event.type === 'error'));
});

test('HmrManager builds the HMR client again when a file changes after the build failed', async () => {
	let now = 1_000_000;
	const rootDir = createTempRoot('ecopages-hmr-runtime-change');
	const { manager } = await startHmrManagerAt(rootDir, 0, () => now);
	manager.setEnabled(true);
	const bundle = vi.spyOn(BrowserBundleService.prototype, 'bundle').mockRejectedValue(new Error('broken vendor'));
	assert.equal(await manager.ensureRuntimeReady(), false);

	const pending = () => {
		const sent: string[] = [];
		manager.sendPendingBuildErrors({ send: (payload) => sent.push(payload) });
		return sent;
	};
	assert.equal(pending().length, 1);

	bundle.mockRestore();
	now += 2_000;
	await manager.handleFileChanges([writeSourceFile(rootDir, 'src/notes.txt', 'changed')]);

	assert.deepEqual(pending(), []);
});

test('HmrManager skips a change to a registered file that was removed', async () => {
	const rootDir = createTempRoot('ecopages-hmr-missing-file');
	const entrypointPath = writeSourceFile(
		rootDir,
		'src/pages/deleted-page.tsx',
		'export default function Page() { return null; }',
	);
	const { manager, broadcasts } = await startHmrManagerAt(rootDir, 1);
	await manager.registerEntrypoint(entrypointPath);
	fs.rmSync(entrypointPath);

	await manager.handleFileChanges([entrypointPath]);

	assert.deepEqual(broadcasts, []);
});
