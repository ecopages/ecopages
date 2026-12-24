import { spawnSync } from 'node:child_process';

/**
 * Runs the vitest projects that work on Windows, as the Windows CI job does.
 *
 * @remarks
 * The `browser` project needs a Playwright Chromium and is not part of the Windows job. Neither is `eco-commerce`: its
 * database module keeps the file open after `close()`, and Windows then refuses to delete a test's temporary folder.
 */
const args = [
	'exec',
	'vitest',
	'run',
	'--project',
	'shared-core',
	'--project',
	'docs',
	'--project',
	'docs-starter',
	'--project',
	'llm-wiki',
	'--project',
	'ecoshop',
];
const result = spawnSync('pnpm', args, {
	stdio: 'inherit',
	shell: process.platform === 'win32',
});
process.exit(result.status ?? 1);
