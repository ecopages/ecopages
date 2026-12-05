import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { getPackages } from '@manypkg/get-packages';
import { readJsonFile } from './package-utils.ts';

/**
 * The npm dist-tag every canary publishes under. `latest` is never used.
 */
export const CANARY_TAG = 'canary';

/**
 * `<major>.<minor>.<patch>-canary-<UTC datetime>-<short commit>`, as produced by `changeset version --snapshot canary`
 * with the `snapshot.prereleaseTemplate` in `.changeset/config.json`.
 *
 * @remarks
 * The datetime leads the suffix and has a fixed width, so semver compares canaries of one release in publish order.
 */
const canaryVersionPattern = /^\d+\.\d+\.\d+-canary-\d{14}-[0-9a-f]{7}$/u;

const dependencyFields = ['dependencies', 'peerDependencies', 'optionalDependencies'] as const;

export type CanaryManifest = {
	name: string;
	version: string;
	private?: boolean;
	publishConfig?: { directory?: string; tag?: string };
	devDependencies?: Record<string, string>;
} & Partial<Record<(typeof dependencyFields)[number], Record<string, string>>>;

export type CanaryPackage = {
	/** The workspace manifest, after `changeset version --snapshot`. */
	manifest: CanaryManifest;
	/** The manifest `build-npm-packages.ts` wrote into `dist`, which is what npm receives. */
	distManifest: CanaryManifest | undefined;
};

/**
 * Lists everything that would make a canary publish unsafe or inconsistent.
 *
 * @remarks
 * Run it after versioning and building, before `changeset publish`. `changeset publish` publishes any package whose
 * version is not on npm, so a skipped or failed snapshot step would otherwise push a stable version under `canary`.
 * Failing closed here is what keeps the dist-tag and the version in step.
 *
 * The public packages must be exactly the `fixed` group of `.changeset/config.json`: a package outside it would not move
 * to the canary version, and a new package has no npm trusted publisher until its first release.
 */
export function findCanaryProblems(packages: CanaryPackage[], fixedGroup: string[]): string[] {
	if (packages.length === 0) {
		return ['no publishable package found'];
	}

	const names = new Set(packages.map(({ manifest }) => manifest.name));
	const versions = new Set(packages.map(({ manifest }) => manifest.version));
	const problems = findFixedGroupProblems(names, fixedGroup);

	if (versions.size > 1) {
		problems.push(`packages do not share one version: ${[...versions].sort().join(', ')}`);
	}

	for (const pkg of packages) {
		problems.push(...findSourceProblems(pkg.manifest));
		if (pkg.distManifest) {
			problems.push(...findDistProblems(pkg.manifest, pkg.distManifest, names));
		} else {
			problems.push(`${pkg.manifest.name} has no dist/package.json; build before publishing`);
		}
	}

	return problems;
}

function findFixedGroupProblems(names: Set<string>, fixedGroup: string[]): string[] {
	return [
		...[...names]
			.filter((name) => !fixedGroup.includes(name))
			.map((name) => `${name} is public but not in the fixed group, so it would not move to the canary version`),
		...fixedGroup
			.filter((name) => !names.has(name))
			.map((name) => `${name} is in the fixed group but is not a public workspace package`),
	];
}

function findSourceProblems(manifest: CanaryManifest): string[] {
	const problems: string[] = [];

	if (!canaryVersionPattern.test(manifest.version)) {
		problems.push(`${manifest.name}@${manifest.version} is not a canary version`);
	}

	if (manifest.publishConfig?.tag !== undefined) {
		problems.push(`${manifest.name} sets publishConfig.tag, which would override the canary tag`);
	}

	if (manifest.publishConfig?.directory !== 'dist') {
		problems.push(`${manifest.name} does not publish from dist; stamp the publish directory before publishing`);
	}

	return problems;
}

function findDistProblems(manifest: CanaryManifest, distManifest: CanaryManifest, names: Set<string>): string[] {
	const problems: string[] = [];

	if (distManifest.name !== manifest.name) {
		problems.push(`${manifest.name}: dist/package.json is named ${distManifest.name}`);
	}

	if (distManifest.publishConfig?.tag !== undefined) {
		problems.push(`${manifest.name}: dist/package.json sets publishConfig.tag`);
	}

	if (distManifest.version !== manifest.version) {
		problems.push(
			`${manifest.name}: dist is ${distManifest.version} but the workspace manifest is ${manifest.version}`,
		);
	}

	for (const field of [...dependencyFields, 'devDependencies'] as const) {
		for (const [name, range] of Object.entries(distManifest[field] ?? {})) {
			if (range.startsWith('workspace:')) {
				problems.push(`${manifest.name} ${field}.${name} is "${range}", which npm cannot resolve`);
			} else if (names.has(name) && range !== manifest.version) {
				problems.push(`${manifest.name} ${field}.${name} is "${range}", expected "${manifest.version}"`);
			}
		}
	}

	return problems;
}

export type NpmDryRun = {
	name: string;
	version: string;
	tag: string;
};

/**
 * Reads the tag and the package out of `npm publish --dry-run` output.
 *
 * @remarks
 * npm prints `Publishing to <registry> with tag <tag> and <access> access (dry-run)` and then `+ <name>@<version>`.
 */
export function parseNpmDryRun(output: string): NpmDryRun {
	const tag = /Publishing to \S+ with tag (\S+) and \w+ access \(dry-run\)/u.exec(output)?.[1];
	const published = /^\+ (\S+)@([^@\s]+)$/mu.exec(output);
	if (!tag || !published) {
		throw new Error(`Unrecognised npm publish --dry-run output:\n${output}`);
	}

	return { name: published[1], version: published[2], tag };
}

/**
 * Reads the package out of `pnpm publish --dry-run` output.
 *
 * @remarks
 * pnpm prints `<emoji> <name>@<version> -> <registry>` and `Skip publishing <name>@<version> (dry run)` but not the tag,
 * so the tag is checked from the arguments `changeset publish` passes and from npm's own dry run.
 */
export function parsePnpmDryRun(output: string): { name: string; version: string } {
	const skipped = /^\[WARN\] Skip publishing (\S+)@([^@\s]+) \(dry run\)$/mu.exec(output);
	if (!skipped) {
		throw new Error(`Unrecognised pnpm publish --dry-run output:\n${output}`);
	}

	return { name: skipped[1], version: skipped[2] };
}

export type RecordedPublish = {
	args: string[];
	cwd: string;
};

/**
 * Lists the ways the recorded `pnpm publish` calls differ from "every package, once, under `canary`".
 */
export function findPublishCallProblems(calls: RecordedPublish[], packages: CanaryPackage[]): string[] {
	const problems: string[] = [];

	for (const call of calls) {
		const tagIndex = call.args.indexOf('--tag');
		const tag = tagIndex === -1 ? undefined : call.args[tagIndex + 1];
		if (tag !== CANARY_TAG) {
			problems.push(`${call.cwd} would publish with tag ${tag ?? '(none, so latest)'}`);
		}
	}

	const publishedDirs = new Set(calls.map((call) => path.resolve(call.cwd)));
	if (publishedDirs.size !== calls.length) {
		problems.push('a package would be published more than once');
	}

	if (calls.length !== packages.length) {
		problems.push(`${calls.length} packages would be published, expected ${packages.length}`);
	}

	return problems;
}

/**
 * Lists the public workspace packages the way Changesets does, through `@manypkg/get-packages`, whatever folder they are in.
 */
async function readPackages(repoRoot: string): Promise<{ dir: string; package: CanaryPackage }[]> {
	const { packages } = await getPackages(repoRoot);

	return packages
		.filter(({ packageJson }) => !packageJson.private)
		.sort((a, b) => a.dir.localeCompare(b.dir))
		.map(({ dir }) => {
			const distManifestPath = path.join(dir, 'dist', 'package.json');
			return {
				dir,
				package: {
					manifest: readJsonFile<CanaryManifest>(path.join(dir, 'package.json')),
					distManifest: existsSync(distManifestPath)
						? readJsonFile<CanaryManifest>(distManifestPath)
						: undefined,
				},
			};
		});
}

/**
 * Looks up the latest published version of a package, or `undefined` when npm has never seen it.
 */
export type PublishedVersionLookup = (name: string) => Promise<string | undefined>;

/**
 * Reads the registry through `npm view`, which needs no credentials.
 *
 * @remarks
 * A 404 means the package was never published. Any other failure throws, so a network error cannot read as "published".
 */
export const lookupPublishedVersion: PublishedVersionLookup = async (name) => {
	const result = spawnSync('npm', ['view', name, 'version'], { encoding: 'utf8' });
	if (result.status === 0) {
		return result.stdout.trim();
	}

	if (result.stderr.includes('E404')) {
		return undefined;
	}

	throw new Error(`npm view ${name} version failed:\n${result.stderr}`);
};

/**
 * Lists the packages whose first publish would go through the canary path.
 *
 * @remarks
 * A package with no published version has no npm trusted publisher yet, and a first publish under `canary` would leave
 * it without a `latest`. The first publish has to be a release, so the check fails closed, and also when the registry
 * cannot be read.
 */
export async function findUnpublishedProblems(names: string[], lookup: PublishedVersionLookup): Promise<string[]> {
	const problems: string[] = [];

	for (const name of names) {
		try {
			if ((await lookup(name)) === undefined) {
				problems.push(`${name} has no published version; its first publish must be a release, not a canary`);
			}
		} catch (error) {
			problems.push(
				`could not check whether ${name} is published: ${error instanceof Error ? error.message : error}`,
			);
		}
	}

	return problems;
}

/**
 * A stand-in for `pnpm` that `changeset publish` runs during a dry run.
 *
 * @remarks
 * `changeset publish` has no dry-run mode. It asks the registry about each package with `pnpm info` and publishes with
 * `pnpm publish`, resolving both through `PATH`. This stand-in answers `info` with "not found", appends every
 * `publish` call to a log and publishes nothing, so the real command line runs against the real manifests with no
 * network write and no credentials. It never forwards a call to the real `pnpm`.
 */
const fakePnpmSource = `#!/usr/bin/env node
const { appendFileSync } = require('node:fs');
const [command, ...args] = process.argv.slice(2);
if (command === 'info') {
	process.stdout.write(JSON.stringify({ error: { code: 'ERR_PNPM_PACKAGE_NOT_FOUND', message: 'not found' } }));
	process.exit(1);
}
if (command === 'publish') {
	appendFileSync(process.env.CANARY_PUBLISH_LOG, JSON.stringify({ args, cwd: process.cwd() }) + '\\n');
	process.exit(0);
}
process.stderr.write('fake pnpm: unsupported command ' + command + '\\n');
process.exit(2);
`;

/**
 * A stand-in for `npm` and `yarn` that fails every call.
 *
 * @remarks
 * `changeset publish` picks its publish tool from the lockfile. If that ever changed, the dry run would reach for a tool
 * it has no stand-in for, so these make it fail instead of running the real one.
 */
const failingToolSource = `#!/bin/sh
echo "dry run: unexpected call to $(basename "$0") $*" >&2
exit 3
`;

function run(command: string, args: string[], options: { cwd: string; env?: NodeJS.ProcessEnv }): string {
	return execFileSync(command, args, {
		cwd: options.cwd,
		env: options.env ?? process.env,
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'inherit'],
	});
}

/**
 * Runs a command and returns stdout and stderr together.
 *
 * @remarks
 * npm prints the `Publishing to ... with tag` line on stderr and the `+ name@version` line on stdout.
 */
function runCombined(command: string, args: string[], options: { cwd: string; env?: NodeJS.ProcessEnv }): string {
	const result = spawnSync(command, args, { cwd: options.cwd, env: options.env ?? process.env, encoding: 'utf8' });
	const output = `${result.stderr}${result.stdout}`;
	if (result.status !== 0) {
		throw new Error(`${command} ${args.join(' ')} exited with ${result.status}:\n${output}`);
	}

	return output;
}

function readFixedGroup(repoRoot: string): string[] {
	const config = readJsonFile<{ fixed?: string[][] }>(path.join(repoRoot, '.changeset', 'config.json'));
	return (config.fixed ?? []).flat();
}

async function checkCommand(repoRoot: string): Promise<void> {
	const packages = (await readPackages(repoRoot)).map(({ package: pkg }) => pkg);
	const problems = [
		...findCanaryProblems(packages, readFixedGroup(repoRoot)),
		...(await findUnpublishedProblems(
			packages.map(({ manifest }) => manifest.name),
			lookupPublishedVersion,
		)),
	];
	if (problems.length > 0) {
		throw new Error(`Refusing to publish a canary:\n- ${problems.join('\n- ')}`);
	}

	console.log(`Canary check passed: ${packages.length} packages at ${packages[0].manifest.version}`);
}

/**
 * Versions, builds and publishes in dry-run mode, then restores the checkout.
 *
 * @remarks
 * It rewrites manifests, deletes changesets and builds `dist`, so it needs a clean tree and puts it back with
 * `git restore` and `git clean` on `packages/` and `.changeset/` when it ends. Nothing is published: `changeset
 * publish` runs against {@link fakePnpmSource}, and the real `pnpm publish` and `npm publish` run with `--dry-run`. `changeset version` calls the GitHub API
 * for the changelog, so `GITHUB_TOKEN` must be set (`GITHUB_TOKEN=$(gh auth token)` works locally).
 */
async function dryRunCommand(repoRoot: string): Promise<void> {
	if (!process.env.GITHUB_TOKEN) {
		throw new Error('Set GITHUB_TOKEN: changeset version reads pull request links from the GitHub API.');
	}

	if (run('git', ['status', '--porcelain'], { cwd: repoRoot }).trim() !== '') {
		throw new Error('The dry run rewrites tracked files and restores them afterwards, so it needs a clean tree.');
	}

	const scratch = mkdtempSync(path.join(tmpdir(), 'canary-dry-run-'));
	try {
		console.log('1. changeset version --snapshot canary');
		run('pnpm', ['exec', 'changeset', 'version', '--snapshot', CANARY_TAG], { cwd: repoRoot });

		console.log('2. build dist and stamp the publish directory');
		run('node', ['scripts/build-npm-packages.ts', '--stamp-publish-directory'], { cwd: repoRoot });

		console.log('3. check the versions and manifests');
		await checkCommand(repoRoot);
		const packages = await readPackages(repoRoot);

		console.log('4. changeset publish --tag canary --no-git-tag, against a stand-in pnpm');
		const binDir = path.join(scratch, 'bin');
		const log = path.join(scratch, 'publish.log');
		mkdirSync(binDir);
		writeFileSync(log, '');
		writeFileSync(path.join(binDir, 'pnpm'), fakePnpmSource);
		for (const tool of ['npm', 'yarn']) {
			writeFileSync(path.join(binDir, tool), failingToolSource);
		}
		for (const tool of ['pnpm', 'npm', 'yarn']) {
			chmodSync(path.join(binDir, tool), 0o755);
		}
		run('node', ['node_modules/@changesets/cli/bin.js', 'publish', '--tag', CANARY_TAG, '--no-git-tag'], {
			cwd: repoRoot,
			env: { ...process.env, PATH: `${binDir}${path.delimiter}${process.env.PATH}`, CANARY_PUBLISH_LOG: log },
		});
		const calls = readFileSync(log, 'utf8')
			.split('\n')
			.filter(Boolean)
			.map((line) => JSON.parse(line) as RecordedPublish);
		const callProblems = findPublishCallProblems(
			calls,
			packages.map(({ package: pkg }) => pkg),
		);
		if (callProblems.length > 0) {
			throw new Error(`The publish plan is wrong:\n- ${callProblems.join('\n- ')}`);
		}

		console.log('5. pnpm publish --dry-run --tag canary from each package directory, as CI publishes');
		for (const { dir, package: pkg } of packages) {
			const output = runCombined(
				'pnpm',
				['publish', '--dry-run', '--tag', CANARY_TAG, '--access', 'public', '--no-git-checks'],
				{ cwd: dir, env: { ...process.env, NPM_CONFIG_PROVENANCE: 'false' } },
			);
			const result = parsePnpmDryRun(output);
			if (result.version !== pkg.manifest.version || result.name !== pkg.manifest.name) {
				throw new Error(`pnpm would publish ${result.name}@${result.version}`);
			}
		}

		console.log('6. npm publish --dry-run --tag canary from each dist, which prints the tag');
		for (const { dir, package: pkg } of packages) {
			const output = runCombined(
				'npm',
				['publish', path.join(dir, 'dist'), '--dry-run', '--tag', CANARY_TAG, '--access', 'public'],
				{ cwd: repoRoot, env: { ...process.env, NPM_CONFIG_PROVENANCE: 'false' } },
			);
			const result = parseNpmDryRun(output);
			if (
				result.tag !== CANARY_TAG ||
				result.version !== pkg.manifest.version ||
				result.name !== pkg.manifest.name
			) {
				throw new Error(`npm would publish ${result.name}@${result.version} under ${result.tag}`);
			}
			console.log(`   ${result.name}@${result.version} -> dist-tag ${result.tag}`);
		}

		console.log(`Dry run passed: ${packages.length} packages, all under "${CANARY_TAG}", none under "latest".`);
	} finally {
		rmSync(scratch, { recursive: true, force: true });
		run('git', ['restore', '--staged', '--worktree', '--source=HEAD', '--', '.'], { cwd: repoRoot });
		run('git', ['clean', '-fdq', '--', 'packages', '.changeset'], { cwd: repoRoot });
	}
}

if (import.meta.main) {
	const repoRoot = path.resolve(import.meta.dirname, '..');
	const command = process.argv[2];

	try {
		if (command === 'check') {
			await checkCommand(repoRoot);
		} else if (command === 'dry-run') {
			await dryRunCommand(repoRoot);
		} else {
			throw new Error('Usage: node scripts/canary.ts <check|dry-run>');
		}
	} catch (error) {
		console.error(error instanceof Error ? error.message : error);
		process.exitCode = 1;
	}
}
