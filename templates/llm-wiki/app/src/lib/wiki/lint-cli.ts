import { join } from 'node:path';
import { env } from '../env';
import { resolveSourcesDir, resolveVaultDir } from './ingest';
import { lintWiki } from './lint';

const wikiDir = resolveVaultDir(process.cwd());
const result = await lintWiki({
	wikiDir,
	sourcesDir: resolveSourcesDir(process.cwd()),
	wikiRoot: join(wikiDir, '..'),
	categoryMode: env.WIKI_CATEGORY_MODE,
	homeSlug: env.WIKI_HOME_SLUG,
});

const errors = result.findings.filter((finding) => finding.severity === 'error');
const warnings = result.findings.filter((finding) => finding.severity === 'warning');

for (const finding of result.findings) {
	const page = finding.page ?? '';
	console.log(`${finding.severity.padEnd(7)} ${finding.code.padEnd(16)} ${page}  ${finding.message}`);
}

console.log(`\nwiki lint: ${errors.length} error(s), ${warnings.length} warning(s)`);
process.exit(errors.length > 0 ? 1 : 0);
