import { path } from '@ecopages/file-system/path';
import { loadEcoPagesUserConfig } from '@ecopages/core/config';
import { fileSystem } from '@ecopages/file-system';
import {
	collectViewIntegrations,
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
function viewOwnerToRewrite(filePath, entryPath) {
	if (isExemptFromViewReference(filePath, { entryPath })) {
		return undefined;
	}
	const owner = findViewOwner(integrations, filePath);
	if (!owner || !isViewModule(filePath, fileSystem.readFileSync(filePath))) {
		return undefined;
	}
	return owner;
}

/**
 * The loader Bun compiles a file with by its extension.
 *
 * @remarks
 * Bun's `onLoad` must return the module, so a file the hook leaves as it is goes back with its own source.
 */
function bunLoaderFor(filePath) {
	const extension = path.extname(filePath).slice(1);
	if (extension === 'tsx' || extension === 'jsx') return extension;
	if (/^[cm]?ts$/.test(extension)) return 'ts';
	return 'js';
}

function viewModuleLoadResult(filePath, integrationName) {
	return {
		format: 'module',
		source: viewReferenceModuleSource(filePath, integrationName),
		shortCircuit: true,
	};
}

const integrations = await loadViewIntegrations();
const entryPath = resolvePreloadEntryPath();

if (process.versions.bun) {
	const bun = globalThis.Bun;
	const extensions = [...new Set(integrations.flatMap((integration) => [...integration.extensions]))];
	if (typeof bun?.plugin === 'function' && extensions.length > 0) {
		bun.plugin({
			name: 'ecopages-imported-views',
			setup(builder) {
				builder.onLoad({ filter: viewExtensionFilter(extensions) }, (args) => {
					const owner = viewOwnerToRewrite(args.path, entryPath);
					if (owner) {
						return { contents: viewReferenceModuleSource(args.path, owner.name), loader: 'js' };
					}
					return { contents: fileSystem.readFileSync(args.path), loader: bunLoaderFor(args.path) };
				});
			},
		});
	}
} else {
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

			const owner = viewOwnerToRewrite(filePath, entryPath);
			if (!owner) {
				return nextLoad(url, context);
			}

			return viewModuleLoadResult(filePath, owner.name);
		},
	});
}
