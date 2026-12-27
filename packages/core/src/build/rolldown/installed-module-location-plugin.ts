import MagicString from 'magic-string';
import type { RolldownPlugin } from 'rolldown';
import { parseModuleSource } from '../../cache/module-parse-cache.ts';
import { isScriptModule } from '../../plugins/eco-factory-calls.ts';
import { findImportMetaReads } from '../preserve-import-meta-transform.ts';
import { parserLanguage } from './parser-language.ts';
import { fromRolldownModuleId } from './rolldown-module-id.ts';

const LOCATION_MODULE = '\0ecopages:installed-module-location:';
const LOCATION_MODULE_ID = new RegExp(`^${LOCATION_MODULE}`, 'u');
/** What the id ends with, since Rolldown would take one that ends with the `.cjs` of its file for CommonJS. */
const LOCATION_SUFFIX = '.location.js';

/** What follows the path of a located file in the output, so the path reads as no import. The location leaves it out. */
export const LOCATION_HASH = '#location';

const COMMONJS_LOCATION = /\b__(?:dirname|filename)\b/u;

/** The module that says where the installed file at `reference`, a path from the graph's folder, is. */
const createLocationModule = (reference: string): string => `import { basename, dirname as folderOf } from 'node:path';
import { fileURLToPath } from 'node:url';
const location = new URL(${JSON.stringify(`${reference}${LOCATION_HASH}`)}, import.meta.url);
location.hash = '';
export const url = location.href;
export const filename = fileURLToPath(url);
export const dirname = folderOf(filename);
export const file = basename(filename);
export { dirname as dir, filename as path };
`;

/**
 * Tells each installed module the server graph bundles where its own file is, and not where the graph emits it.
 *
 * @remarks
 * A package may read a file beside its code, from `import.meta` or, in CommonJS, `__dirname`. The graph leaves most
 * packages installed, but not one it has to compile, such as a package that server components use, whose code then
 * runs from the graph's folder. The path to its file is one string literal in a module of its own, so a standalone
 * build can point it at the copy of the package, and CommonJS can load it with a `require()`, as it has no
 * `import.meta`.
 *
 * It runs before the other transforms, on the module's own source, but after the one that makes an entry of each server
 * Worker, which finds the file of a Worker by the `import.meta.url` beside it.
 *
 * @param locate - Names an installed file by its path from the graph's folder, and records that the graph names it so,
 * with a {@link LOCATION_HASH}.
 */
export function createInstalledModuleLocationPlugin(locate: (file: string) => string): RolldownPlugin {
	return {
		name: 'ecopages-installed-module-location',
		resolveId: {
			filter: { id: LOCATION_MODULE_ID },
			handler: (id) => ({ id, moduleSideEffects: false }),
		},
		load: {
			filter: { id: LOCATION_MODULE_ID },
			handler: (id) => ({
				code: createLocationModule(id.slice(LOCATION_MODULE.length, -LOCATION_SUFFIX.length)),
				moduleType: 'js',
			}),
		},
		transform: {
			order: 'pre',
			filter: { id: /\/node_modules\//u, code: /\bimport\.meta\b|\b__(?:dirname|filename)\b/u },
			handler(code, id, meta) {
				const file = fromRolldownModuleId(id).replace(/\?.*$/u, '');
				if (id.startsWith('\0') || !isScriptModule(file)) return null;
				const { program, module } = parseModuleSource(id, code, { lang: parserLanguage(meta.moduleType) });
				const first = program.body.find((statement) => !('directive' in statement && statement.directive));
				const reads = module.hasModuleSyntax ? findImportMetaReads(program) : [];
				if (!first || (reads.length === 0 && (module.hasModuleSyntax || !COMMONJS_LOCATION.test(code)))) {
					return null;
				}
				const source = new MagicString(code);
				const location = JSON.stringify(`${LOCATION_MODULE}${locate(file)}${LOCATION_SUFFIX}`);
				let binding = '__ecoModuleLocation';
				while (code.includes(binding)) binding = `_${binding}`;
				for (const { start, end, property } of reads) source.overwrite(start, end, `${binding}.${property}`);
				source.appendLeft(
					first.start,
					module.hasModuleSyntax
						? `import * as ${binding} from ${location};\n`
						: `var { dirname: __dirname, filename: __filename } = require(${location});\n`,
				);
				return { code: source.toString(), map: source.generateMap({ hires: true }) };
			},
		},
	};
}
