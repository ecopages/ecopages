import { spawnSync, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { rmSync } from 'node:fs';

/** How long a process gets to end after SIGTERM before it is sent SIGKILL. */
const STOP_GRACE_MS = 5_000;

/**
 * Ends `child` and the processes it started, and resolves once `child` has exited.
 *
 * @remarks
 * `ecopages start` runs the app in a child of the CLI. Elsewhere than Windows, SIGTERM reaches the CLI, which
 * forwards it to that child and exits once the child has; SIGKILL would end the CLI alone and leave the app
 * serving. On Windows a signal ends only the process it is sent to, so `taskkill /T` ends the whole tree.
 */
export async function stopProcessTree(child: ChildProcess): Promise<void> {
	if (child.exitCode !== null || child.signalCode !== null || child.pid === undefined) return;
	const exited = once(child, 'exit');
	if (process.platform === 'win32') {
		spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']);
		await exited;
		return;
	}
	child.kill('SIGTERM');
	const kill = setTimeout(() => child.kill('SIGKILL'), STOP_GRACE_MS);
	await exited;
	clearTimeout(kill);
}

/**
 * Removes the app folder a test copied, once the processes that ran in it have been stopped.
 *
 * @remarks
 * On Windows a process that `taskkill /T` ended below the one a test started may still hold its working folder
 * for a moment after that one exited, and a folder in use cannot be removed: Node retries the removal for that.
 */
export function removeAppDir(appDir: string): void {
	rmSync(appDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
