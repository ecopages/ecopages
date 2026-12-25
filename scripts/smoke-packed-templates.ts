import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { approvePnpmBuilds } from '../packages/ecopages/bin/pnpm-build-approvals.js';
import { findPublishablePackageDirs, readJsonFile, writeJsonFile } from './package-utils.ts';
import { findTemplate, readTemplateManifest, templateBuildOutputs } from './template-manifest.ts';
import { readServedOrigin } from '../packages/core/__fixtures__/served-origin.ts';

type PackageJson = {
	name: string;
	[key: string]: unknown;
};

const repoRoot = path.resolve(import.meta.dirname, '..');
const defaultTemplateIds = [
	'html',
	'jsx',
	'jsx-postcss',
	'jsx-css-modules',
	'react',
	'react-postcss',
	'solid',
	'blog-solid',
	'lit-jsx',
	'electrobun',
	'eco-commerce',
	'ecoshop',
	'docs-starter',
];
const dependencyBlocks = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];
const serverStopTimeoutMs = 10_000;
const serverReadyTimeoutMs = 120_000;

let failures = 0;

function report(status: 'PASS' | 'FAIL', label: string, detail?: string): void {
	console.log(`${status} ${label}${detail ? `: ${detail}` : ''}`);
	if (status === 'FAIL') failures += 1;
}

/**
 * Runs one smoke step, prints its PASS or FAIL line and reports whether it passed.
 */
async function step(label: string, run: () => void | Promise<void>): Promise<boolean> {
	const startedAt = Date.now();
	try {
		await run();
		report('PASS', label, `${((Date.now() - startedAt) / 1000).toFixed(1)}s`);
		return true;
	} catch (error) {
		report('FAIL', label, error instanceof Error ? error.message : String(error));
		return false;
	}
}

function run(command: string, args: string[], cwd: string): string {
	try {
		return execFileSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
	} catch (error) {
		const { stdout, stderr } = error as { stdout?: string; stderr?: string };
		const tail = ([stdout, stderr].filter(Boolean).join('\n') || String(error))
			.trimEnd()
			.split('\n')
			.slice(-25)
			.join('\n');
		throw new Error(`${command} ${args.join(' ')} failed, last lines:\n${tail}`);
	}
}

function findFreePort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const server = net.createServer();
		server.once('error', reject);
		server.listen(0, () => {
			const { port } = server.address() as net.AddressInfo;
			server.close(() => resolve(port));
		});
	});
}

/**
 * Packs every built publishable package the way `changeset publish` does, from inside `dist`.
 *
 * @returns Package name to absolute tarball path.
 */
function packPackages(tarballsDir: string): Map<string, string> {
	const tarballs = new Map<string, string>();
	for (const packageDir of findPublishablePackageDirs(path.join(repoRoot, 'packages')).sort()) {
		const distDir = path.join(packageDir, 'dist');
		const { name } = readJsonFile<PackageJson>(path.join(distDir, 'package.json'));
		const { filename } = JSON.parse(
			run('pnpm', ['pack', '--json', '--pack-destination', tarballsDir], distDir),
		) as {
			filename: string;
		};
		tarballs.set(name, path.resolve(tarballsDir, path.basename(filename)));
	}
	return tarballs;
}

/**
 * Copies a template into a standalone project that installs every Ecopages package from its tarball.
 *
 * @returns The package directory inside the project, where the template's `package.json` sits.
 *
 * @remarks
 * The whole template is copied, as `ecopages init` copies it, so a package in a subfolder (`packageDirectory`)
 * keeps the sibling files it reads, such as the llm-wiki app's `../wiki`.
 * pnpm 11 ignores `overrides` in `package.json`, so they live in the project's `pnpm-workspace.yaml`.
 * Without them, pnpm resolves the sibling packages that the tarballs depend on from the registry and
 * the smoke test would run published code. `minimumReleaseAge: 0` lets a template depend on a just-published release.
 * Both are added to the file `ecopages init` writes, which alone approves install scripts: an install that needs an
 * approval a new project would not have fails here too.
 */
function createProject(templateId: string, projectRoot: string, tarballs: Map<string, string>): string {
	const template = findTemplate(readTemplateManifest(), templateId);
	const projectDir = path.join(projectRoot, template.packageDirectory);

	cpSync(path.join(repoRoot, 'templates', template.source), projectRoot, {
		recursive: true,
		filter: (source) =>
			![
				'node_modules',
				'.eco',
				'dist',
				'.hutch',
				'.cottontail-tmp',
				'.data',
				'build',
				'artifacts',
				'.env',
			].includes(path.basename(source)),
	});

	const packageJsonPath = path.join(projectDir, 'package.json');
	const packageJson = readJsonFile<Record<string, unknown>>(packageJsonPath);
	for (const blockName of dependencyBlocks) {
		const block = packageJson[blockName] as Record<string, string> | undefined;
		for (const dependencyName of Object.keys(block ?? {})) {
			const tarball = tarballs.get(dependencyName);
			if (tarball) block![dependencyName] = `file:${tarball}`;
		}
	}
	writeJsonFile(packageJsonPath, packageJson);

	const overrides = [...tarballs].map(
		([name, tarball]) => `  ${JSON.stringify(name)}: ${JSON.stringify(`file:${tarball}`)}`,
	);
	approvePnpmBuilds(projectDir, 'pnpm');
	appendFileSync(
		path.join(projectDir, 'pnpm-workspace.yaml'),
		['overrides:', ...overrides, 'minimumReleaseAge: 0', ''].join('\n'),
	);
	return projectDir;
}

/**
 * Fails when any package built from this repository was installed from somewhere other than a tarball.
 *
 * @remarks
 * pnpm names each installed package folder `<name>@<version or file specifier>`, so a registry install
 * of a sibling package shows up as `@ecopages+core@0.3.0` instead of `@ecopages+core@file+...`.
 */
function assertInstalledFromTarballs(projectDir: string, tarballs: Map<string, string>): void {
	const installed = readdirSync(path.join(projectDir, 'node_modules/.pnpm'));
	const found = new Set<string>();
	const registry: string[] = [];
	for (const name of tarballs.keys()) {
		const prefix = `${name.replace('/', '+')}@`;
		for (const folder of installed.filter((entry) => entry.startsWith(prefix))) {
			found.add(name);
			if (!folder.startsWith(`${prefix}file+`)) registry.push(folder);
		}
	}
	if (registry.length > 0)
		throw new Error(`installed from the registry instead of a tarball: ${registry.join(', ')}`);
	for (const required of ['ecopages', '@ecopages/core']) {
		if (!found.has(required)) throw new Error(`${required} is not installed, so the check proves nothing`);
	}
}

function waitForExit(child: ChildProcess, timeoutMs: number): Promise<boolean> {
	if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve(true);
	return new Promise((resolve) => {
		const timer = setTimeout(() => resolve(false), timeoutMs);
		child.once('exit', () => {
			clearTimeout(timer);
			resolve(true);
		});
	});
}

/**
 * Signals the server's whole process group, because `npx` and the CLI supervisor each start a child.
 *
 * @remarks
 * `process.kill` throws when the group has already exited, which is the normal case after a clean stop.
 */
function killGroup(child: ChildProcess, signal: NodeJS.Signals): void {
	try {
		process.kill(-child.pid!, signal);
	} catch {
		return;
	}
}

interface ServeSmoke {
	mode: 'preview' | 'start';
	runtimeArgs: string[];
	/** Serve the build with the `src` folder removed, proving the server needs no source files. */
	withoutSource: boolean;
}

interface TemplateSmoke {
	build: [command: string, args: string[]];
	serve?: ServeSmoke;
}

const defaultTemplateSmoke: TemplateSmoke = {
	build: ['npx', ['--no-install', 'ecopages', 'build']],
};

const templateSmokes: Record<string, TemplateSmoke> = {
	html: {
		...defaultTemplateSmoke,
		serve: { mode: 'preview', runtimeArgs: [], withoutSource: false },
	},
	electrobun: {
		build: ['pnpm', ['run', 'build']],
		serve: { mode: 'start', runtimeArgs: ['--runtime', 'bun'], withoutSource: true },
	},
	ecoshop: {
		...defaultTemplateSmoke,
		serve: { mode: 'start', runtimeArgs: [], withoutSource: false },
	},
};

/**
 * Checks that the built project serves `/` and stops on SIGTERM.
 *
 * @remarks
 * `/` is requested at the origin the server logs once it listens (see {@link readServedOrigin}), never at a host of
 * the smoke's choosing, since the server listens and answers only where its own config says.
 */
async function smokeServing(projectDir: string, { mode, runtimeArgs }: ServeSmoke): Promise<void> {
	const port = await findFreePort();
	const child = spawn('npx', ['--no-install', 'ecopages', mode, '--port', String(port), ...runtimeArgs], {
		cwd: projectDir,
		env: { ...process.env, ECOPAGES_PORT: String(port), WORKSPACE_DATA_DIR: path.join(projectDir, '.data') },
		detached: true,
		stdio: ['ignore', 'pipe', 'pipe'],
	});
	let output = '';
	child.stdout!.on('data', (chunk) => (output += chunk));
	child.stderr!.on('data', (chunk) => (output += chunk));
	const killOnExit = () => killGroup(child, 'SIGKILL');
	process.once('exit', killOnExit);

	try {
		let response: Response | undefined;
		const deadline = Date.now() + serverReadyTimeoutMs;
		while (!response && Date.now() < deadline) {
			if (child.exitCode !== null)
				throw new Error(`${mode} exited with ${child.exitCode} before serving\n${output}`);
			const origin = readServedOrigin(output);
			response = origin ? await fetch(`${origin}/`).catch(() => undefined) : undefined;
			if (!response) await new Promise((resolve) => setTimeout(resolve, 500));
		}
		if (!response) throw new Error(`${mode} did not serve / within ${serverReadyTimeoutMs / 1000}s\n${output}`);
		const body = await response.text();
		if (response.status !== 200) throw new Error(`GET / returned ${response.status}`);
		if (!/<html[\s>]/i.test(body)) throw new Error('GET / did not return an HTML document');

		killGroup(child, 'SIGTERM');
		if (!(await waitForExit(child, serverStopTimeoutMs))) {
			throw new Error(`${mode} did not exit within ${serverStopTimeoutMs / 1000}s of SIGTERM`);
		}
	} finally {
		killOnExit();
		process.off('exit', killOnExit);
	}
}

async function smokeTemplate(templateId: string, workDir: string, tarballs: Map<string, string>): Promise<void> {
	const projectRoot = path.join(workDir, 'projects', templateId);
	mkdirSync(projectRoot, { recursive: true });
	let projectDir = projectRoot;
	const label = (name: string) => `${templateId}: ${name}`;
	const { build, serve } = templateSmokes[templateId] ?? defaultTemplateSmoke;
	const outputs = templateBuildOutputs(findTemplate(readTemplateManifest(), templateId));

	const steps: Array<[string, () => void | Promise<void>]> = [
		[
			'create project from tarballs',
			() => {
				projectDir = createProject(templateId, projectRoot, tarballs);
			},
		],
		['pnpm install', () => void run('pnpm', ['install', '--no-frozen-lockfile'], projectDir)],
		['every repository package comes from a tarball', () => assertInstalledFromTarballs(projectDir, tarballs)],
		['ecopages build', () => void run(build[0], build[1], projectDir)],
		['typecheck', () => void run('pnpm', ['run', 'typecheck'], projectDir)],
		...outputs.map((output): [string, () => void] => [
			`${output} exists`,
			() => {
				if (!existsSync(path.join(projectDir, output))) throw new Error(`${output} is missing`);
			},
		]),
	];
	if (serve) {
		steps.push([
			serve.withoutSource
				? `ecopages ${serve.mode} serves / without source files and stops`
				: `ecopages ${serve.mode} serves / and stops`,
			() => {
				if (serve.withoutSource) rmSync(path.join(projectDir, 'src'), { recursive: true });
				return smokeServing(projectDir, serve);
			},
		]);
	}

	for (const [name, action] of steps) {
		if (!(await step(label(name), action))) return;
	}
}

/**
 * Builds and packs every public package, installs the requested templates from those tarballs, builds
 * and type-checks them, and serves the builds for `html`, `electrobun` and `ecoshop`. Exits non-zero when any step fails.
 *
 * @remarks
 * This is the slow, network-using release check, run locally or before a release. CI runs it only for
 * the `changeset-release/main` pull request and on manual dispatch. Every pull request instead runs
 * `check:ignored` and `smoke:templates`. Neither builds the npm packages, so in CI the import check
 * inside `build-npm-packages.ts` runs only here and when a release or a canary is published.
 * `--skip-build` reuses the existing `dist` folders.
 */
async function main(): Promise<void> {
	const { positionals, values } = parseArgs({
		allowPositionals: true,
		options: { 'skip-build': { type: 'boolean', default: false } },
	});
	const templateIds = positionals.length > 0 ? positionals : defaultTemplateIds;
	const workDir = mkdtempSync(path.join(os.tmpdir(), 'ecopages-smoke-packed-'));
	const startedAt = Date.now();
	const removeWorkDir = () => rmSync(workDir, { recursive: true, force: true });
	process.once('exit', removeWorkDir);
	for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => process.exit(130));

	try {
		if (!values['skip-build']) {
			await step('build npm packages', () => void run('node', ['scripts/build-npm-packages-cli.ts'], repoRoot));
		}
		let tarballs = new Map<string, string>();
		const packed = await step('pnpm pack every package from dist', () => {
			tarballs = packPackages(path.join(workDir, 'tarballs'));
		});
		if (packed) {
			for (const templateId of templateIds) await smokeTemplate(templateId, workDir, tarballs);
		}
	} finally {
		removeWorkDir();
	}

	const seconds = ((Date.now() - startedAt) / 1000).toFixed(0);
	console.log(failures === 0 ? `All steps passed in ${seconds}s.` : `${failures} step(s) failed in ${seconds}s.`);
	process.exitCode = failures === 0 ? 0 : 1;
}

await main();
