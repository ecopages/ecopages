import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';

/** Whether a folder above `projectDir` holds a `pnpm-workspace.yaml`. */
function isInPnpmWorkspace(projectDir) {
	let dir = path.fromNative(fileSystem.realpath(projectDir));
	while (path.dirname(dir) !== dir) {
		dir = path.dirname(dir);
		if (fileSystem.exists(path.join(dir, 'pnpm-workspace.yaml'))) return true;
	}
	return false;
}

/**
 * Writes a `pnpm-workspace.yaml` that approves the install script of esbuild, the only one that the
 * dependencies of an Ecopages project run.
 *
 * @remarks
 * The `ecopages` CLI brings esbuild in through `tsx`. pnpm 11 fails an install that meets an install script nobody
 * approved. It reads approvals only from this file, which npm, Yarn and Bun ignore, so the project gets it whichever
 * package manager created it.
 *
 * `packages` names the project alone: pnpm 9 and the first releases of pnpm 10 refuse the file without it. With it,
 * pnpm 9 and 10.0 take the project for a workspace root and ask for `-w` on `pnpm add`; later releases do not.
 *
 * A project whose template ships the file keeps it. A project created inside a pnpm workspace gets none, because the
 * file would cut it off from that workspace, whose own root holds the approvals. Inside an npm, Yarn or Bun workspace
 * it gets the file, since pnpm reads neither `workspaces` in a `package.json` nor `lerna.json`.
 *
 * @param {string} projectDir The folder that holds the project's `package.json`.
 */
export function approvePnpmBuilds(projectDir) {
	const workspaceFile = path.join(projectDir, 'pnpm-workspace.yaml');
	if (fileSystem.exists(workspaceFile)) return;
	if (isInPnpmWorkspace(projectDir)) return;

	const { dependencies, devDependencies } = JSON.parse(
		fileSystem.readFileSync(path.join(projectDir, 'package.json')),
	);
	if (dependencies?.ecopages === undefined && devDependencies?.ecopages === undefined) return;
	fileSystem.write(workspaceFile, 'packages:\n  - .\nallowBuilds:\n  esbuild: true\n');
}
