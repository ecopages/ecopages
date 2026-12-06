import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';

const WORKSPACE_ROOT_FILES = ['pnpm-workspace.yaml', 'lerna.json'] as const;

/**
 * @remarks
 * A `package.json` that does not parse marks no workspace, as Vite's search reads it: a broken manifest in a folder
 * above the app is not the app's to fix.
 */
function declaresWorkspaces(dir: string): boolean {
	const manifest = path.join(dir, 'package.json');
	if (!fileSystem.exists(manifest)) return false;
	try {
		const { workspaces } = JSON.parse(fileSystem.readFileSync(manifest)) as { workspaces?: unknown };
		return workspaces !== undefined;
	} catch {
		return false;
	}
}

/**
 * The real path of the workspace `appRoot` belongs to: the nearest folder at or above it with `pnpm-workspace.yaml`,
 * `lerna.json` or a `package.json` that declares `workspaces`, or `appRoot` itself.
 *
 * @remarks
 * The route scan routes no file a link leads to whose real path lies outside it, and the dev transform serves no
 * such file, as Vite's `server.fs.allow` defaults to the root its `searchForWorkspaceRoot` finds by the same files: a
 * symlink in the app followed to a folder of the monorepo is routed and served, one to a folder outside it is not.
 */
export function findWorkspaceRoot(appRoot: string): string {
	const start = path.fromNative(fileSystem.realpath(appRoot));
	for (let dir = start; ; dir = path.dirname(dir)) {
		if (WORKSPACE_ROOT_FILES.some((file) => fileSystem.exists(path.join(dir, file))) || declaresWorkspaces(dir)) {
			return dir;
		}
		if (path.dirname(dir) === dir) return start;
	}
}
