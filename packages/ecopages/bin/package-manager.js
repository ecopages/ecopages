import { spawn } from 'node:child_process';

/**
 * Starts a package manager in `cwd`, with its output in this terminal.
 *
 * @remarks
 * On Windows npm and pnpm are usually `.cmd` files, which Node starts only through a shell. A shell reads its command
 * line, so `args` must hold nothing that comes from the user or a path: only `cwd` does, and it is not part of the
 * line. The line is one string because Node warns about an argument list given to a shell.
 *
 * @param {'npm' | 'pnpm' | 'bun'} packageManager
 * @param {string[]} args Fixed words, such as `run` and `dev`.
 * @param {string} cwd
 */
export function spawnPackageManager(packageManager, args, cwd) {
	if (process.platform !== 'win32') return spawn(packageManager, args, { cwd, stdio: 'inherit' });
	return spawn([packageManager, ...args].join(' '), { cwd, stdio: 'inherit', shell: true });
}
