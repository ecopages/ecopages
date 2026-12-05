import { path } from '@ecopages/file-system/path';
import { loadEcoPagesUserConfig } from '@ecopages/core/config';
import { fileSystem } from '@ecopages/file-system';
import {
	collectViewIntegrations,
	exactPathFilter,
	findViewOwner,
	isExemptFromViewReference,
	isViewModule,
	viewExtensionFilter,
	viewReferenceModuleSource,
} from '@ecopages/core/view-reference';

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
 * Whether Bun's runtime `onLoad` hands a file whose callback returns `undefined` to the next loader.
 *
 * @remarks
 * Bun releases up to 1.4.5 throw "onLoad() expects an object returned" instead (oven-sh/bun#5303), so a callback
 * that matched a file must load it. The probe imports a file of its own through such a callback.
 */
async function bunOnLoadFallsThrough(bun) {
	const probe = path.toNative(path.fromFileUrl(import.meta.resolve('./bun-onload-fallthrough-probe.js')));
	bun.plugin({
		name: 'ecopages-onload-fallthrough-probe',
		setup(builder) {
			builder.onLoad({ filter: exactPathFilter([probe]) }, () => undefined);
		},
	});
	try {
		const { loadedBySource } = await import(probe);
		return loadedBySource === true;
	} catch {
		return false;
	}
}

/**
 * Registers the Bun plugin that turns the entry's imports of views into View References.
 *
 * @remarks
 * Where `onLoad` falls through, every file of a view extension goes to the callback, which leaves the plain ones to
 * the next loader. Elsewhere a matched file cannot be left (oven-sh/bun#5303), so the filter names exactly the views
 * the server graph build would make references of, found by its own scan of the entry's import graph
 * (`scanSourceEntryViews`); any other file, a CommonJS module or one another plugin loads, keeps the loader Bun or
 * that plugin gives it. Once every supported Bun release falls through, the scan can go.
 */
async function registerBunViewReferences(bun, entryPath) {
	if (await bunOnLoadFallsThrough(bun)) {
		const integrations = await loadViewIntegrations();
		const extensions = [...new Set(integrations.flatMap((integration) => [...integration.extensions]))];
		bun.plugin({
			name: 'ecopages-imported-views',
			setup(builder) {
				builder.onLoad({ filter: viewExtensionFilter(extensions) }, (args) => {
					const owner = viewOwnerToRewrite(integrations, args.path, entryPath);
					return owner
						? { contents: viewReferenceModuleSource(args.path, owner.name), loader: 'js' }
						: undefined;
				});
			},
		});
		return;
	}
	const { scanSourceEntryViews } = await import('@ecopages/core/server-graph');
	const views = await scanSourceEntryViews(entryPath);
	if (!views || views.size === 0) return;
	const viewsByNativePath = new Map([...views].map(([file, owner]) => [path.toNative(file), owner]));
	bun.plugin({
		name: 'ecopages-imported-views',
		setup(builder) {
			builder.onLoad({ filter: exactPathFilter(viewsByNativePath.keys()) }, (args) => ({
				contents: viewReferenceModuleSource(args.path, viewsByNativePath.get(args.path)),
				loader: 'js',
			}));
		},
	});
}

const entryPath = resolvePreloadEntryPath();

if (process.versions.bun) {
	await registerBunViewReferences(globalThis.Bun, entryPath);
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
