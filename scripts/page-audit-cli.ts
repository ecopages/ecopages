import { execFileSync } from 'node:child_process';
import { needsPageAudit } from './page-audit.ts';

const [base, head] = process.argv.slice(2);
if (!base || !head) throw new Error('Usage: page-audit-cli.ts <base> <head>');

const changedFiles = execFileSync('git', ['diff', '--name-only', base, head], { encoding: 'utf8' }).split('\n');
console.log(needsPageAudit(changedFiles));
