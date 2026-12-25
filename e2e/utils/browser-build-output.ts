import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Markers of the development update code, which no production browser build may contain: React Refresh, the page
 * refetch after a hot update with its request header, the marker of a stylesheet a CSS edit refreshed, and the build
 * error overlay.
 */
export const DEVELOPMENT_UPDATE_CODE =
	/react-refresh|__ecoRefresh|performReactRefresh|x-ecopages-page-refetch|data-eco-hmr-(?:href|inline)|__ecopages_build_error__|could not be refetched/u;

/**
 * A marker of the head merge, which runs on a client navigation and after a hot update, so a production build of a
 * Page without a router has no use for it.
 */
export const HEAD_MERGE_CODE = /Navigation head update requires a full document navigation/u;

/** The JavaScript and HTML files under `clientDir`, a build's browser output, with their text. */
export function readBrowserOutput(clientDir: string): Array<{ file: string; text: string }> {
	return readdirSync(clientDir, { withFileTypes: true, recursive: true })
		.filter((entry) => entry.isFile() && /\.(?:js|html)$/u.test(entry.name))
		.map((entry) => {
			const filePath = path.join(entry.parentPath, entry.name);
			return { file: path.relative(clientDir, filePath), text: readFileSync(filePath, 'utf-8') };
		});
}
