import { checkCommand, dryRunCommand } from './canary.ts';

/**
 * Runs `check` or `dry-run` from `canary.ts` against the repository in the current directory.
 *
 * @remarks
 * This file has no `import.meta.main` guard: that is undefined under some loaders, which would turn a failed check into a
 * silent success. The checks themselves are in `canary.ts`.
 */
const command = process.argv[2];

try {
	if (command === 'check') {
		await checkCommand(process.cwd());
	} else if (command === 'dry-run') {
		await dryRunCommand(process.cwd());
	} else {
		throw new Error('Usage: node scripts/canary-cli.ts <check|dry-run>');
	}
} catch (error) {
	console.error(error instanceof Error ? error.message : error);
	process.exitCode = 1;
}
