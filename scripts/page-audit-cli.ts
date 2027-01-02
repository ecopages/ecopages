import { execFileSync } from 'node:child_process';
import { needsPageAudit } from './page-audit.ts';

/**
 * The files changed between `base` and `head`, or `undefined` when git cannot compare them.
 *
 * @remarks
 * A force push can leave `base` out of the history; the audit then runs, as for any change it cannot rule out. Git's
 * error still shows in the log.
 */
function findChangedFiles(base: string, head: string): string[] | undefined {
	try {
		return execFileSync('git', ['diff', '--name-only', base, head], {
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'inherit'],
		}).split('\n');
	} catch {
		return undefined;
	}
}

const [base, head] = process.argv.slice(2);
if (!base || !head) throw new Error('Usage: page-audit-cli.ts <base> <head>');

const changedFiles = findChangedFiles(base, head);
console.log(changedFiles === undefined || needsPageAudit(changedFiles));
