import { path } from '@ecopages/file-system/path';
import {
	exactPathFilter,
	loaderPathSpelling,
	viewExtensionFilter,
	viewReferenceModuleSource,
} from '@ecopages/core/view-reference';

const PROBE_FILE_NAME = 'bun-onload-fallthrough-probe.js';

/**
 * The environment variable that hands `scan-entry-views.js` the marker of its result line: a value the parent draws
 * for each run, so no line the config logs can be read as the result.
 */
export const SCAN_RESULT_MARKER_ENV = 'ECOPAGES_ENTRY_VIEWS_MARKER';

/**
 * How Bun's runtime `onLoad` behaves: whether a callback that returns `undefined` hands the file to the next loader,
 * and how it spells the paths it passes.
 *
 * @remarks
 * Bun releases up to 1.4.5 throw "onLoad() expects an object returned" instead (oven-sh/bun#5303). The probe imports
 * a file of its own through a callback that records the path it receives and returns `undefined`. Only a callback that
 * ran counts: an import that succeeds without it proves nothing. The recorded path tells how to spell an exact-path
 * filter, such as backslashes on Windows.
 *
 * @throws When the callback never ran, or received a path in neither spelling.
 */
export async function probeBunOnLoad(bun, probeFile, importModule = (file) => import(file)) {
	let seen;
	bun.plugin({
		name: 'ecopages-onload-fallthrough-probe',
		setup(builder) {
			builder.onLoad({ filter: new RegExp(`[\\\\/]${PROBE_FILE_NAME.replaceAll('.', '\\.')}$`) }, (args) => {
				seen = args.path;
				return undefined;
			});
		},
	});
	let loaded = false;
	try {
		loaded = (await importModule(probeFile)).loadedBySource === true;
	} catch {
		loaded = false;
	}
	const spell = seen === undefined ? undefined : loaderPathSpelling(seen, probeFile);
	if (!spell) {
		throw new Error(
			`ecopages: Bun's onLoad ${seen === undefined ? 'never ran' : `received ${seen}`} for ${probeFile}, so the view reference preload cannot tell how it names files.`,
		);
	}
	return { fallsThrough: loaded, spell };
}

/**
 * Registers the Bun plugin that turns the entry's imports of views into View References.
 *
 * @remarks
 * Where `onLoad` falls through, every file of a view extension goes to the callback, which leaves the plain ones to
 * the next loader. Elsewhere a matched file cannot be left (oven-sh/bun#5303), so the filter names exactly the views
 * the server graph build would make references of, which `scanViews` finds with the build's own scan of the entry's
 * import graph; any other file, a CommonJS module or one another plugin loads, keeps the loader Bun or that plugin
 * gives it. Once every supported Bun release falls through, the scan can go.
 *
 * @param options.loadIntegrations - The Integrations of the app, for the fallthrough branch.
 * @param options.viewOwnerOf - The Integration whose view a file is, or `undefined`, for the fallthrough branch.
 * @param options.scanViews - The views of the entry's graph, by forward-slash path, with their Integration.
 */
export async function registerBunViewReferences({
	bun,
	probeFile = path.fromFileUrl(import.meta.resolve(`./${PROBE_FILE_NAME}`)),
	importModule,
	loadIntegrations,
	viewOwnerOf,
	scanViews,
}) {
	const { fallsThrough, spell } = await probeBunOnLoad(bun, probeFile, importModule);
	if (fallsThrough) {
		const integrations = await loadIntegrations();
		const extensions = [...new Set(integrations.flatMap((integration) => [...integration.extensions]))];
		bun.plugin({
			name: 'ecopages-imported-views',
			setup(builder) {
				builder.onLoad({ filter: viewExtensionFilter(extensions) }, (args) => {
					const owner = viewOwnerOf(integrations, args.path);
					return owner
						? { contents: viewReferenceModuleSource(args.path, owner.name), loader: 'js' }
						: undefined;
				});
			},
		});
		return;
	}
	const views = await scanViews();
	if (views.size === 0) return;
	const owners = new Map([...views].map(([file, owner]) => [spell(file), owner]));
	bun.plugin({
		name: 'ecopages-imported-views',
		setup(builder) {
			builder.onLoad({ filter: exactPathFilter(owners.keys()) }, (args) => ({
				contents: viewReferenceModuleSource(args.path, owners.get(args.path)),
				loader: 'js',
			}));
		},
	});
}
