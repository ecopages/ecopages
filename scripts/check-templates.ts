import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { assertTemplateAgentSkills } from './sync-template-agent-skills.ts';
import { readTemplateManifest, templateBuildOutputs } from './template-manifest.ts';

type PackageJson = {
	name?: string;
	private?: boolean;
	dependencies?: Record<string, string>;
	devDependencies?: Record<string, string>;
	peerDependencies?: Record<string, string>;
	optionalDependencies?: Record<string, string>;
};

const repoRoot = path.resolve(import.meta.dirname, '..');
const templatesRoot = path.join(repoRoot, 'templates');
const latestCompatibleExternalRanges: Record<string, string> = {
	'@ecopages/jsx': '^0.16.3',
	'@ecopages/radiant': '^0.16.3',
	'@ecopages/radiant-themes': '^0.10.0',
	'@ecopages/radiant-ui': '^0.10.0',
	'@ecopages/signals': '^0.16.3',
};

function readJson<T>(filePath: string): T {
	return JSON.parse(readFileSync(filePath, 'utf8')) as T;
}

function collectPackageJsonPaths(root: string): string[] {
	const paths: string[] = [];
	for (const entry of readdirSync(root, { withFileTypes: true })) {
		if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.agents') continue;
		const entryPath = path.join(root, entry.name);
		if (entry.isDirectory()) {
			paths.push(...collectPackageJsonPaths(entryPath));
		} else if (entry.name === 'package.json') {
			paths.push(entryPath);
		}
	}
	return paths;
}

const manifest = readTemplateManifest();
const templateDirectories = readdirSync(templatesRoot, { withFileTypes: true })
	.filter((entry) => entry.isDirectory())
	.map((entry) => entry.name)
	.sort();
const manifestIds = manifest.templates.map((template) => template.id).sort();

if (new Set(manifest.templates.map((template) => template.order)).size !== manifest.templates.length) {
	throw new Error('Template manifest order values must be unique.');
}

if (manifest.templates.filter((template) => template.default).length !== 1) {
	throw new Error('Template manifest must declare exactly one default template.');
}

if (JSON.stringify(templateDirectories) !== JSON.stringify(manifestIds)) {
	throw new Error(
		`Template manifest mismatch. Directories: ${templateDirectories.join(', ')}; manifest: ${manifestIds.join(', ')}.`,
	);
}

const workspacePackageNames = new Set(
	collectPackageJsonPaths(path.join(repoRoot, 'packages'))
		.map((filePath) => readJson<PackageJson>(filePath))
		.filter((manifestEntry) => Boolean(manifestEntry.name) && !manifestEntry.private)
		.map((manifestEntry) => manifestEntry.name!),
);
workspacePackageNames.add('ecopages');

for (const template of manifest.templates) {
	for (const field of ['id', 'displayName', 'description', 'category', 'source', 'packageDirectory']) {
		if (!template[field as keyof typeof template]) throw new Error(`Template ${template.id} is missing ${field}.`);
	}
	if (template.integrations.length === 0) throw new Error(`Template ${template.id} must list an integration.`);
	templateBuildOutputs(template);
	const templateRoot = path.join(templatesRoot, template.source);
	const packagePath = path.join(templateRoot, template.packageDirectory, 'package.json');
	if (!statSync(templateRoot).isDirectory()) throw new Error(`Missing template directory: ${template.source}`);
	const packageJson = readJson<PackageJson>(packagePath);
	const expectedPackageName = `@ecopages/template-${template.id}`;
	if (packageJson.name !== expectedPackageName) {
		throw new Error(
			`${template.id}: package name must be ${expectedPackageName} (found ${packageJson.name ?? 'missing'}).`,
		);
	}

	const tsconfigPath = path.join(templateRoot, template.packageDirectory, 'tsconfig.json');
	if (statSync(tsconfigPath).isFile()) {
		const { include = [], exclude = [] } = readJson<{ include?: string[]; exclude?: string[] }>(tsconfigPath);
		if (!include.includes('.eco/types.d.ts') || exclude.includes('.eco')) {
			throw new Error(`${template.id}: tsconfig must include .eco/types.d.ts, the app's types entry.`);
		}
	}

	for (const block of [
		packageJson.dependencies,
		packageJson.devDependencies,
		packageJson.peerDependencies,
		packageJson.optionalDependencies,
	]) {
		for (const [dependencyName, version] of Object.entries(block ?? {})) {
			const latestCompatibleRange = latestCompatibleExternalRanges[dependencyName];
			if (latestCompatibleRange && version !== latestCompatibleRange) {
				throw new Error(
					`${template.id}: ${dependencyName} must use the latest compatible range ${latestCompatibleRange} (found ${version}).`,
				);
			}
			if (workspacePackageNames.has(dependencyName) && version !== 'workspace:*') {
				throw new Error(`${template.id}: ${dependencyName} must use workspace:* (found ${version}).`);
			}
			if (version.startsWith('workspace:') && !workspacePackageNames.has(dependencyName)) {
				throw new Error(`${template.id}: unknown workspace package ${dependencyName}.`);
			}
			if (version === 'latest' || version === '*' || version === 'workspace:^' || version === 'workspace:~') {
				throw new Error(`${template.id}: unsupported dependency range ${dependencyName}@${version}.`);
			}
			if (dependencyName.startsWith('@ecopages/') && /-(?:alpha|beta)\./u.test(version)) {
				throw new Error(`${template.id}: stale Ecopages prerelease ${dependencyName}@${version}.`);
			}
		}
	}
}

/**
 * Templates written for the origin root, left out of {@link assertTemplateLinksUseBasePath}.
 *
 * @remarks
 * `electrobun` is a desktop app on a fixed local origin; `eco-commerce` and `ecoshop` are storefronts whose forms,
 * endpoints and agent URLs are written for the origin root; `html` is plain HTML, which cannot call `withBasePath()`.
 */
const ORIGIN_ROOT_TEMPLATES = new Set(['electrobun', 'eco-commerce', 'ecoshop', 'html']);

/**
 * A way a template source spells a URL for the browser without the app's `basePath`, in the files it applies to.
 *
 * @remarks
 * Each rule is something the build leaves as written, so it has to go through `withBasePath()`, `toAbsoluteUrl()` or
 * a relative URL: a JSX `href`, `src` or `action`, a navigation or redirect target, a fixed image `publicPath` that
 * replaces the Image Processor's `basePath` default, and a root-relative `url()` or manifest icon.
 */
type BasePathRule = { files: RegExp; pattern: RegExp; what: string };

const BASE_PATH_RULES: readonly BasePathRule[] = [
	{
		files: /\.tsx$/u,
		pattern: /\b(?:href|src|action)=(?:"\/(?!\/)|\{['`]\/(?!\/))/u,
		what: 'a root-relative href, src or action',
	},
	{
		files: /\.tsx?$/u,
		pattern:
			/\blocation\.(?:assign|replace)\(\s*(?:['"`]\/(?!\/)|toPagePath\()|\blocation\.href\s*=\s*['"`]\/(?!\/)/u,
		what: 'a navigation to a root-relative string or a bare toPagePath()',
	},
	{
		files: /\.tsx?$/u,
		pattern: /\bnew URL\(\s*(?:toPagePath\(|['"`]\/(?!\/))/u,
		what: 'a URL built from a root-relative string or a bare toPagePath()',
	},
	{
		files: /\.tsx?$/u,
		pattern: /\bpublicPath:\s*['"`]\//u,
		what: 'a fixed image publicPath, which replaces the basePath-aware default',
	},
	{
		files: /\.css$/u,
		pattern: /\burl\(\s*['"]?\/(?!\/)/u,
		what: 'a root-relative url(), which the CSS scanner leaves as written',
	},
	{
		files: /\.webmanifest$/u,
		pattern: /"src":\s*"\//u,
		what: 'a root-relative manifest icon, which resolves against the origin',
	},
];

function collectTemplateSources(directory: string): string[] {
	return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
		const entryPath = path.join(directory, entry.name);
		if (entry.isDirectory()) {
			return ['node_modules', 'dist', '.eco', '.agents', 'test'].includes(entry.name)
				? []
				: collectTemplateSources(entryPath);
		}
		return /\.(?:tsx?|css|webmanifest)$/u.test(entry.name) && !entry.name.includes('.test.') ? [entryPath] : [];
	});
}

/**
 * Fails on a template URL that leaves out the app's `basePath` ({@link BASE_PATH_RULES}), so a template served under a
 * `basePath` keeps working: such a URL goes through `withBasePath()` or `toAbsoluteUrl()`, or is relative.
 */
function assertTemplateLinksUseBasePath(templateDirs: readonly string[]): void {
	const offenders = templateDirs
		.filter((dir) => !ORIGIN_ROOT_TEMPLATES.has(dir))
		.flatMap((dir) => collectTemplateSources(path.join(templatesRoot, dir)))
		.flatMap((filePath) =>
			readFileSync(filePath, 'utf8')
				.split('\n')
				.flatMap((line, index) =>
					BASE_PATH_RULES.filter((rule) => rule.files.test(filePath) && rule.pattern.test(line)).map(
						(rule) => `${path.relative(repoRoot, filePath)}:${index + 1}: ${rule.what}`,
					),
				),
		);
	if (offenders.length > 0) {
		throw new Error(
			`Template URLs must carry the app's basePath, so the template works under one:\n${offenders.join('\n')}`,
		);
	}
}

console.log(`Validated ${manifest.templates.length} official templates.`);
assertTemplateAgentSkills(
	repoRoot,
	templatesRoot,
	manifest.templates.map((template) => template.id),
);
console.log('Validated template agent skill packs.');
assertTemplateLinksUseBasePath(manifest.templates.map((template) => template.source));
console.log('Validated template links under a basePath.');
