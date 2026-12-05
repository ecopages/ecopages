import { path } from '@ecopages/file-system/path';
import { loadEcoPagesUserConfig } from '@ecopages/core/config';
import { fileSystem } from '@ecopages/file-system';
import { spawnSync } from 'node:child_process';
import {
	collectViewIntegrations,
	findViewOwner,
	isExemptFromViewReference,
	isViewModule,
	viewReferenceModuleSource,
} from '@ecopages/core/view-reference';
import { registerBunViewReferences, SCAN_RESULT_PREFIX } from './bun-view-references.js';

async function loadViewIntegrations() {
	try {
		const { config } = await loadEcoPagesUserConfig();
		return collectViewIntegrations(config.integrations ?? []);
	} catch {
		return collectViewIntegrations([]);
	}
}

function resolvePreloadEntryPath() {
	const fromEnv = process.env.ECOPAGES_ENTRY_FILE;
	if (fromEnv) {
		return path.resolve(fromEnv);
	}
	const bunMain = globalThis.Bun?.main;
	if (typeof bunMain === 'string' && bunMain.length > 0) {
		return bunMain;
	}
	return path.resolve('app.ts');
}

/** The Integration whose view this import is, or `undefined` when the file loads as itself. */
function viewOwnerToRewrite(integrations, filePath, entryPath) {
	if (isExemptFromViewReference(filePath, { entryPath })) {
		return undefined;
	}
	const owner = findViewOwner(integrations, filePath);
	if (!owner || !isViewModule(filePath, fileSystem.readFileSync(filePath))) {
		return undefined;
	}
	return owner;
}

function viewModuleLoadResult(filePath, integrationName) {
	return {
		format: 'module',
		source: viewReferenceModuleSource(filePath, integrationName),
		shortCircuit: true,
	};
}

/**
 * The views of the entry's import graph, with their Integration, from `scan-entry-views.js` run in a process of its
 * own, since the scan finalizes the config the entry's `createApp` finalizes.
 *
 * @throws When the scan fails, with its output.
 */
function scanEntryViews(entryPath) {
	const script = path.toNative(path.fromFileUrl(import.meta.resolve('./scan-entry-views.js')));
	const result = spawnSync(process.execPath, [script, entryPath], {
		cwd: path.cwd(),
		encoding: 'utf8',
		env: process.env,
	});
	const line = result.stdout?.split('\n').find((output) => output.startsWith(SCAN_RESULT_PREFIX));
	if (result.status !== 0 || line === undefined) {
		throw new Error(
			`ecopages: the scan of ${entryPath} for views failed.\n${result.stdout ?? ''}${result.stderr ?? ''}`,
		);
	}
	return new Map(JSON.parse(line.slice(SCAN_RESULT_PREFIX.length)));
}

const entryPath = resolvePreloadEntryPath();

if (process.versions.bun) {
	await registerBunViewReferences({
		bun: globalThis.Bun,
		loadIntegrations: loadViewIntegrations,
		viewOwnerOf: (integrations, filePath) => viewOwnerToRewrite(integrations, filePath, entryPath),
		scanViews: () => scanEntryViews(entryPath),
	});
} else {
	const integrations = await loadViewIntegrations();
	const { registerHooks } = await import('node:module');
	registerHooks({
		load(url, context, nextLoad) {
			if (!url.startsWith('file:')) {
				return nextLoad(url, context);
			}

			let filePath;
			try {
				filePath = path.fromFileUrl(url);
			} catch {
				return nextLoad(url, context);
			}

			const owner = viewOwnerToRewrite(integrations, filePath, entryPath);
			if (!owner) {
				return nextLoad(url, context);
			}

			return viewModuleLoadResult(filePath, owner.name);
		},
	});
}
