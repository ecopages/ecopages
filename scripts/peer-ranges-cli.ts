import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { findStalePeerRanges, type PeerRangeRegistry } from './peer-ranges.ts';

function npmView(spec: string): unknown {
	const output = execFileSync('npm', ['view', spec, 'version', '--json'], { encoding: 'utf8' }).trim();
	return output === '' ? [] : JSON.parse(output);
}

/**
 * The npm registry, with npm's own range matching.
 *
 * @remarks
 * `npm view <name>@<range> version` lists the published versions that satisfy the range, so no semver library is
 * needed and the ranges match exactly as npm resolves them on install.
 */
const npmRegistry: PeerRangeRegistry = {
	latest: (packageName) => String(npmView(`${packageName}@latest`)),
	satisfies: (packageName, range, version) => {
		const versions = npmView(`${packageName}@${range}`);
		return (Array.isArray(versions) ? versions : [versions]).includes(version);
	},
};

const violations = findStalePeerRanges(path.resolve(import.meta.dirname, '..', 'packages'), npmRegistry);
for (const { packageName, peerName, range, latest } of violations) {
	console.error(`${packageName}: peer ${peerName} ${range} excludes the latest published version, ${latest}.`);
}
if (violations.length > 0) process.exit(1);
console.log('Every peer range on Radiant packages accepts their latest published version.');
