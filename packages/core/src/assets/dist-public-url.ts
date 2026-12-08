import { path } from '@ecopages/file-system/path';
import { joinBasePath } from '../utils/base-path.ts';

/**
 * The URL a browser requests `file`, written under the client output `distDir`, at: its path from `distDir`, under
 * the Base Path.
 *
 * @remarks
 * The one rule for every URL core emits for a built file, since `dist/client` is laid out from the site root and
 * the site is served under `basePath`.
 */
export function distPublicUrl(basePath: string, distDir: string, file: string): string {
	return joinBasePath(basePath, `/${path.relative(distDir, file)}`);
}
