import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { onTestFinished, test } from 'vitest';
import {
	CANARY_TAG,
	findCanaryProblems,
	findPublishCallProblems,
	findUnpublishedProblems,
	parseNpmDryRun,
	parsePnpmDryRun,
	type CanaryManifest,
	type CanaryPackage,
} from './canary.ts';

const repoRoot = path.resolve(import.meta.dirname, '..');

/**
 * The environment without `GIT_*` variables.
 *
 * @remarks
 * A git hook runs with `GIT_DIR` and `GIT_INDEX_FILE` set for the outer repository, which would make the fixture's own
 * `git` calls act on that repository instead.
 */
const cleanGitEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));

/**
 * `cleanGitEnv` plus a registry that refuses connections at once, so a child process never reaches npm and never retries.
 *
 * @remarks
 * `canary-cli.ts check` asks the registry whether each package is published. Pointing it at a closed port makes that
 * read fail, which is the case the command must refuse, and keeps the tests independent of the network.
 */
const hermeticEnv = { ...cleanGitEnv, npm_config_registry: 'http://127.0.0.1:9', npm_config_fetch_retries: '0' };
const version = '0.11.0-canary-20261204221742-f6ee2ce';

function canaryPackage(name: string, overrides: Partial<CanaryManifest> = {}, dist: Partial<CanaryManifest> = {}) {
	const manifest: CanaryManifest = { name, version, publishConfig: { directory: 'dist' }, ...overrides };
	return { manifest, distManifest: { ...manifest, ...dist } } satisfies CanaryPackage;
}

const fixedGroup = ['@ecopages/core', '@ecopages/react'];

function consistentSet(): CanaryPackage[] {
	return [
		canaryPackage('@ecopages/core'),
		canaryPackage('@ecopages/react', {}, { dependencies: { '@ecopages/core': version, react: '^19' } }),
	];
}

test('a consistent canary set has no problems', () => {
	assert.deepEqual(findCanaryProblems(consistentSet(), fixedGroup), []);
});

test('a stable version is refused, so a skipped snapshot step cannot publish it under canary', () => {
	const packages = [canaryPackage('@ecopages/core', { version: '0.11.0' }, { version: '0.11.0' })];
	assert.deepEqual(findCanaryProblems(packages, ['@ecopages/core']), [
		'@ecopages/core@0.11.0 is not a canary version',
	]);
});

test('packages at different versions are refused', () => {
	const other = '0.11.0-canary-20261204221800-abcdef0';
	const problems = findCanaryProblems(
		[...consistentSet(), canaryPackage('@ecopages/mdx', { version: other }, { version: other })],
		[...fixedGroup, '@ecopages/mdx'],
	);
	assert.match(problems[0], /do not share one version/);
});

test('an internal dependency that is not the exact canary version is refused', () => {
	const packages = [
		canaryPackage('@ecopages/core'),
		canaryPackage('@ecopages/react', {}, { peerDependencies: { '@ecopages/core': '^0.10.0' } }),
	];
	assert.deepEqual(findCanaryProblems(packages, ['@ecopages/core', '@ecopages/react']), [
		`@ecopages/react peerDependencies.@ecopages/core is "^0.10.0", expected "${version}"`,
	]);
});

test('an unbuilt package or one that does not publish from dist is refused', () => {
	const unbuilt: CanaryPackage = {
		manifest: { name: '@ecopages/core', version, publishConfig: { directory: 'dist' } },
		distManifest: undefined,
	};
	assert.match(findCanaryProblems([unbuilt], ['@ecopages/core'])[0], /no dist\/package\.json/);

	const unstamped = canaryPackage('@ecopages/core', { publishConfig: {} });
	assert.match(findCanaryProblems([unstamped], ['@ecopages/core'])[0], /does not publish from dist/);
});

test('the public packages must be exactly the fixed group', () => {
	assert.deepEqual(findCanaryProblems(consistentSet(), ['@ecopages/core']), [
		'@ecopages/react is public but not in the fixed group, so it would not move to the canary version',
	]);
	assert.deepEqual(findCanaryProblems(consistentSet(), [...fixedGroup, '@ecopages/mdx']), [
		'@ecopages/mdx is in the fixed group but is not a public workspace package',
	]);
});

test('a workspace range, a publishConfig tag or a renamed dist package is refused', () => {
	const workspaceRange = [
		canaryPackage('@ecopages/core'),
		canaryPackage('@ecopages/react', {}, { dependencies: { '@ecopages/core': 'workspace:*' } }),
	];
	assert.deepEqual(findCanaryProblems(workspaceRange, fixedGroup), [
		'@ecopages/react dependencies.@ecopages/core is "workspace:*", which npm cannot resolve',
	]);

	const tagged = [canaryPackage('@ecopages/core', { publishConfig: { directory: 'dist', tag: 'latest' } })];
	assert.deepEqual(findCanaryProblems(tagged, ['@ecopages/core']), [
		'@ecopages/core sets publishConfig.tag, which would override the canary tag',
		'@ecopages/core: dist/package.json sets publishConfig.tag',
	]);

	const renamed = [canaryPackage('@ecopages/core', {}, { name: 'other' })];
	assert.deepEqual(findCanaryProblems(renamed, ['@ecopages/core']), [
		'@ecopages/core: dist/package.json is named other',
	]);
});

test('a package with no published version is refused, so its first publish is a release', async () => {
	const lookup = async (name: string) => (name === '@ecopages/new' ? undefined : '0.10.3');

	assert.deepEqual(await findUnpublishedProblems(['@ecopages/core', '@ecopages/new'], lookup), [
		'@ecopages/new has no published version; its first publish must be a release, not a canary',
	]);
	assert.deepEqual(await findUnpublishedProblems(['@ecopages/core'], lookup), []);
});

test('an empty answer from npm reads as unpublished', async () => {
	assert.deepEqual(await findUnpublishedProblems(['@fixture/a'], async () => undefined), [
		'@fixture/a has no published version; its first publish must be a release, not a canary',
	]);
});

test('an unreadable registry fails the check closed instead of reading as published', async () => {
	const lookup = async () => {
		throw new Error('network down');
	};

	assert.deepEqual(await findUnpublishedProblems(['@ecopages/core'], lookup), [
		'could not check whether @ecopages/core is published: network down',
	]);
});

test('parseNpmDryRun reads the tag, name and version from npm output', () => {
	const output = [
		'npm notice name: @ecopages/core',
		`npm notice version: ${version}`,
		'npm notice Publishing to https://registry.npmjs.org/ with tag canary and public access (dry-run)',
		`+ @ecopages/core@${version}`,
		'',
	].join('\n');

	assert.deepEqual(parseNpmDryRun(output), { name: '@ecopages/core', version, tag: 'canary' });
	assert.throws(() => parseNpmDryRun('+ ecopages@1.0.0'), /Unrecognised/);
});

test('parsePnpmDryRun reads the package pnpm would publish', () => {
	const output = `📦 @ecopages/core@${version} → https://registry.npmjs.org/\n[WARN] Skip publishing @ecopages/core@${version} (dry run)\n`;

	assert.deepEqual(parsePnpmDryRun(output), { name: '@ecopages/core', version });
	assert.throws(() => parsePnpmDryRun('Published'), /Unrecognised/);
});

test('findPublishCallProblems accepts one canary-tagged publish per package and refuses a missing tag', () => {
	const packages = consistentSet();
	const calls = [
		{ args: ['--json', '--access', 'public', '--tag', CANARY_TAG, '--no-git-checks'], cwd: '/repo/packages/core' },
		{ args: ['--json', '--access', 'public', '--tag', CANARY_TAG, '--no-git-checks'], cwd: '/repo/packages/react' },
	];
	assert.deepEqual(findPublishCallProblems(calls, packages), []);

	const untagged = [calls[0], { args: ['--json', '--access', 'public'], cwd: '/repo/packages/react' }];
	assert.deepEqual(findPublishCallProblems(untagged, packages), [
		'/repo/packages/react would publish with tag (none, so latest)',
	]);

	const latest = [calls[0], { args: ['--tag', 'latest'], cwd: '/repo/packages/react' }];
	assert.deepEqual(findPublishCallProblems(latest, packages), ['/repo/packages/react would publish with tag latest']);

	assert.deepEqual(findPublishCallProblems([calls[0]], packages), ['1 packages would be published, expected 2']);
});

test('the changesets snapshot config produces the canary version format', () => {
	const config = JSON.parse(readFileSync(path.join(repoRoot, '.changeset/config.json'), 'utf8')) as {
		snapshot?: { useCalculatedVersion?: boolean; prereleaseTemplate?: string };
	};
	assert.equal(config.snapshot?.useCalculatedVersion, true);
	assert.equal(config.snapshot?.prereleaseTemplate, '{tag}-{datetime}-{commit-short}');
});

/**
 * Builds a two-package fixed-group workspace in a git repository and runs the repository's own Changesets CLI in it.
 */
function snapshotWorkspace(changesets: Record<string, string>) {
	const dir = mkdtempSync(path.join(tmpdir(), 'canary-snapshot-'));
	onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
	const write = (file: string, content: unknown) => {
		mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
		writeFileSync(
			path.join(dir, file),
			typeof content === 'string' ? content : `${JSON.stringify(content, null, 2)}\n`,
		);
	};

	write('package.json', { name: 'root', private: true });
	write('pnpm-workspace.yaml', 'packages:\n  - packages/*\n');
	write('.changeset/config.json', {
		changelog: false,
		commit: false,
		fixed: [['@fixture/a', '@fixture/b']],
		access: 'public',
		baseBranch: 'next',
		snapshot: { useCalculatedVersion: true, prereleaseTemplate: '{tag}-{datetime}-{commit-short}' },
	});
	write('packages/a/package.json', { name: '@fixture/a', version: '0.10.2' });
	write('packages/b/package.json', {
		name: '@fixture/b',
		version: '0.10.2',
		dependencies: { '@fixture/a': 'workspace:*' },
	});
	for (const [name, body] of Object.entries(changesets)) {
		write(`.changeset/${name}.md`, body);
	}

	const git = (...args: string[]) =>
		execFileSync(
			'git',
			['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args],
			{
				cwd: dir,
				encoding: 'utf8',
				env: cleanGitEnv,
			},
		);
	git('init', '-q');
	git('add', '.');
	git('commit', '-q', '-m', 'fixture');
	const commit = git('rev-parse', '--short=7', 'HEAD').trim();

	const run = (command: string, args: string[]) =>
		execFileSync(command, args, {
			cwd: dir,
			encoding: 'utf8',
			env: hermeticEnv,
			stdio: ['ignore', 'pipe', 'pipe'],
		});
	const changeset = (...args: string[]) =>
		execFileSync('node', [path.join(repoRoot, 'node_modules/@changesets/cli/bin.js'), ...args], {
			cwd: dir,
			encoding: 'utf8',
			env: cleanGitEnv,
			stdio: ['ignore', 'pipe', 'pipe'],
		});
	const versionOf = (pkg: string) =>
		JSON.parse(readFileSync(path.join(dir, 'packages', pkg, 'package.json'), 'utf8')).version;

	return { changeset, commit, run, versionOf };
}

test('changeset version --snapshot canary moves the whole fixed group to one calculated canary version', () => {
	const { changeset, commit, versionOf } = snapshotWorkspace({
		pending: '---\n"@fixture/a": minor\n---\n\nA change to one package.\n',
	});

	changeset('version', '--snapshot', CANARY_TAG);

	const pattern = new RegExp(`^0\\.11\\.0-canary-\\d{14}-${commit}$`, 'u');
	assert.match(versionOf('a'), pattern);
	assert.equal(versionOf('b'), versionOf('a'));
});

test('changeset version --snapshot exits non-zero with no pending changeset, so no canary is versioned', () => {
	const { changeset, versionOf } = snapshotWorkspace({});

	assert.throws(
		() => changeset('version', '--snapshot', CANARY_TAG),
		(error: { stderr?: string; stdout?: string }) =>
			/No unreleased changesets found/.test(`${error.stdout}${error.stderr}`),
	);
	assert.equal(versionOf('a'), '0.10.2');
});

test('an empty changeset versions nothing, which the workflow reports as a skip', () => {
	const { changeset, versionOf } = snapshotWorkspace({ empty: '---\n---\n' });

	changeset('version', '--snapshot', CANARY_TAG);

	assert.equal(versionOf('a'), '0.10.2');
	assert.equal(versionOf('b'), '0.10.2');
});

test('canary-cli check exits non-zero and says why when the checkout was not versioned as a canary', () => {
	const { run } = snapshotWorkspace({});

	assert.throws(
		() => run('node', [path.join(repoRoot, 'scripts/canary-cli.ts'), 'check']),
		(error: { status?: number; stderr?: string }) =>
			error.status === 1 &&
			/Refusing to publish a canary/.test(error.stderr ?? '') &&
			/could not check whether @fixture\/a is published/.test(error.stderr ?? ''),
	);
});

test('canary-cli refuses an unknown command', () => {
	const { run } = snapshotWorkspace({});

	assert.throws(
		() => run('node', [path.join(repoRoot, 'scripts/canary-cli.ts'), 'publish']),
		(error: { status?: number; stderr?: string }) => error.status === 1 && /Usage:/.test(error.stderr ?? ''),
	);
});

test('the canary scripts always publish under the canary tag and never create git tags', () => {
	const scripts = (
		JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8')) as { scripts: Record<string, string> }
	).scripts;

	assert.match(scripts['canary:publish'], /changeset publish --tag canary --no-git-tag$/);
	assert.match(scripts['canary:publish'], /scripts\/canary-cli\.ts check && changeset publish/);
	assert.equal(scripts['canary:version'], 'changeset version --snapshot canary');
});

/**
 * Returns the text of one top-level job in `publish.yml`.
 */
function jobBlock(workflow: string, job: string): string {
	const match = new RegExp(`^    ${job}:\\n((?:(?:        .*)?\\n)+)`, 'mu').exec(workflow);
	assert.ok(match, `job ${job} is missing from publish.yml`);
	return match[0];
}

test('publish.yml publishes canaries only from a manual dispatch on next, behind CI, with provenance and without touching latest', () => {
	const workflow = readFileSync(path.join(repoRoot, '.github/workflows/publish.yml'), 'utf8');

	assert.doesNotMatch(workflow, /^\s+pull_request/mu, 'a pull request must never reach a publish job');
	assert.match(
		workflow,
		/^    push:\n        branches:\n            - main\n(?:            #.*\n)*(?=    \S)/mu,
		'a push to next must not start the workflow',
	);
	assert.match(workflow, /^    workflow_dispatch:$/mu);

	const publish = jobBlock(workflow, 'publish');
	assert.match(publish, /if: github\.ref == 'refs\/heads\/main'/);

	const gate = jobBlock(workflow, 'canary-gate');
	assert.match(gate, /if: github\.event_name == 'workflow_dispatch' && github\.ref == 'refs\/heads\/next'/);
	assert.match(gate, /cancel-in-progress: true/);
	assert.match(gate, /--branch next/);
	assert.match(gate, /--exit-status/);
	assert.match(gate, /"\$conclusion" != "success"/);
	assert.match(gate, /timeout-minutes: \d+/);
	assert.doesNotMatch(gate, /id-token/);

	const canary = jobBlock(workflow, 'canary');
	assert.match(canary, /needs: canary-gate/);
	assert.match(canary, /if: github\.event_name == 'workflow_dispatch' && github\.ref == 'refs\/heads\/next' && /);
	assert.match(canary, /needs\.canary-gate\.outputs\.pending == 'true'/);
	assert.match(canary, /cancel-in-progress: false/);
	assert.match(canary, /timeout-minutes: \d+/);
	assert.match(canary, /id-token: write/);
	assert.match(canary, /NPM_CONFIG_PROVENANCE: true/);
	assert.match(canary, /pnpm run canary:version/);
	assert.match(canary, /pnpm run canary:publish/);
	assert.doesNotMatch(canary, /changesets\/action|pnpm run release|--tag latest|git push/);
});
