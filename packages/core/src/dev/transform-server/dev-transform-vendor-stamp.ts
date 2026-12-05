import { parseSync } from 'oxc-parser';
import { GRAPH_VERSION_PARAM } from '../../hmr/hmr-asset-paths.ts';
import { collectImportSites } from './dev-transform-import-rewriter.ts';

/**
 * Stands for the vendor graph version in the URL of a browser-first entry that a module-first output imports.
 *
 * @remarks
 * The version changes whenever a build moves a file, so a version written into an output would change the output.
 * The token keeps the output as it is and {@link stampVendorOutput} replaces it with the version the output is
 * served at.
 */
export const GRAPH_VERSION_TOKEN = '__ECO_GRAPH_VERSION__';

const RELATIVE_SIBLING = /^\.\/([\w.-]+\.js)$/u;

/**
 * Names the vendor graph `version` on every import of a vendor build output that loads another file of the build.
 *
 * @remarks
 * A document refuses a file of another graph with `409`, so a file reached through a chunk has to name the version
 * as an entry does: an import of a sibling file of the build gets the `g` query, and the token of a browser-first
 * entry import is replaced. Only the specifier of a static import, a re-export or a literal dynamic import is
 * edited, found by the parser, so a string that holds a path, such as a Worker file name in the package's own data,
 * stays as it is.
 *
 * @param outputFiles - The file names of the build's outputs, as a sibling import writes them after `./`.
 */
export function stampVendorOutput(source: string, version: string, outputFiles: ReadonlySet<string>): string {
	if (!source.includes(GRAPH_VERSION_TOKEN) && !source.includes('"./') && !source.includes("'./")) return source;
	const { program } = parseSync('vendor.js', source, { lang: 'js', sourceType: 'module' });
	const edits: { start: number; end: number; text: string }[] = [];
	for (const site of collectImportSites(program)) {
		const { start, end } = site.literal;
		const quote = source[start]!;
		const sibling = RELATIVE_SIBLING.exec(site.specifier)?.[1];
		if (site.specifier.includes(GRAPH_VERSION_TOKEN)) {
			edits.push({
				start,
				end,
				text: `${quote}${site.specifier.replaceAll(GRAPH_VERSION_TOKEN, version)}${quote}`,
			});
		} else if (sibling !== undefined && outputFiles.has(sibling)) {
			edits.push({ start, end, text: `${quote}./${sibling}?${GRAPH_VERSION_PARAM}=${version}${quote}` });
		}
	}
	let stamped = source;
	for (const { start, end, text } of edits.sort((left, right) => right.start - left.start)) {
		stamped = `${stamped.slice(0, start)}${text}${stamped.slice(end)}`;
	}
	return stamped;
}
