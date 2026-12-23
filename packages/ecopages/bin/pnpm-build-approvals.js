import { findWorkspaceRoot } from '@ecopages/core/cli';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';

/**
 * Writes a `pnpm-workspace.yaml` that approves the install script of esbuild, the only one that the
 * dependencies of an Ecopages project run.
 *
 * @remarks
 * The `ecopages` CLI brings esbuild in through `tsx`. pnpm 11 fails an install that meets an install script nobody
 * approved. It reads approvals only from this file, which npm, Yarn and Bun ignore, so the project gets it whichever
 * package manager created it.
 *
 * `packages` names the project alone: pnpm 9 and the first releases of pnpm 10 refuse the file without it.
 *
 * A project whose template ships the file keeps it. A project created inside a workspace gets none, because the file
 * would cut it off from that workspace, whose own root holds the approvals.
 *
 * @param {string} projectDir The folder that holds the project's `package.json`.
 */
export function approvePnpmBuilds(projectDir) {
	const workspaceFile = path.join(projectDir, 'pnpm-workspace.yaml');
	if (fileSystem.exists(workspaceFile)) return;
	if (findWorkspaceRoot(projectDir) !== path.fromNative(fileSystem.realpath(projectDir))) return;

	const { dependencies, devDependencies } = JSON.parse(
		fileSystem.readFileSync(path.join(projectDir, 'package.json')),
	);
	if (dependencies?.ecopages === undefined && devDependencies?.ecopages === undefined) return;
	fileSystem.write(workspaceFile, 'packages:\n  - .\nallowBuilds:\n  esbuild: true\n');
}
