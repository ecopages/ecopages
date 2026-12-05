import assert from 'node:assert/strict';
import fs from 'node:fs';
import { path } from '@ecopages/file-system/path';
import { test, vi } from 'vitest';
import { BrowserBundleService } from '../../../assets/browser-bundle.service.ts';
import { createTempRoot, startHmrManagerAt, writeSourceFile } from './hmr-manager.test-helpers.ts';

/**
 * Covers the concrete manager's runtime failure and missing-file policy.
 */

test('HmrManager fails loudly and stays enabled when the HMR client fails to build', async () => {
	const { manager } = await startHmrManagerAt(createTempRoot('ecopages-hmr-runtime-failure'));
	manager.setEnabled(true);
	const entrypoints: string[] = [];
	vi.spyOn(BrowserBundleService.prototype, 'bundle').mockImplementation(async (options) => {
		entrypoints.push(...Object.values(options.entrypoints));
		throw new Error('Unexpected end of JSON input');
	});

	await assert.rejects(
		() => manager.ensureRuntimeReady(),
		/Failed to build the HMR client: .*Unexpected end of JSON/u,
	);

	assert.equal(manager.isEnabled(), true);
	assert.ok(entrypoints.includes(path.fromFileUrl(import.meta.resolve('@ecopages/core/hmr/client/hmr-runtime'))));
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
