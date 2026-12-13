import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import { HTTP_ERROR_PAGE_STATUSES } from '../errors/http-error-page-contract.ts';

/** `candidate` when it is a file, or `undefined` when it is missing or a directory. */
export function existingFile(candidate: string): string | undefined {
	return fileSystem.exists(candidate) && !fileSystem.isDirectory(candidate) ? candidate : undefined;
}

/** The `<status>.html` file of the `public/` folder of the app, or `undefined` when there is none. */
export function sourcePublicErrorFile(appConfig: EcoPagesAppConfig, status: number): string | undefined {
	const publicDir = appConfig.absolutePaths?.publicDir;
	return publicDir ? existingFile(path.join(publicDir, `${status}.html`)) : undefined;
}

/**
 * The semantic statuses that have a `<status>.html` file in the `public/` folder of the app.
 *
 * @remarks
 * The build records them in `eco.serve.mjs` (`publicErrorPages`), since a production start has no `public/` to read.
 */
export function listPublicErrorPageStatuses(appConfig: EcoPagesAppConfig): number[] {
	return HTTP_ERROR_PAGE_STATUSES.filter((status) => sourcePublicErrorFile(appConfig, status) !== undefined);
}
