import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
	copyFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, test, vi } from 'vitest';
import { readTemplateManifest } from './template-manifest.ts';

vi.mock('ecopages:content/posts', () => ({
	entries: [{ slug: '100%', title: 'Hundred', description: 'Percent', date: '2026-01-01' }],
}));

vi.mock('@/lib/auth.server', () => ({ auth: { api: { getSession: async () => null } } }));

const templatesRoot = path.resolve(import.meta.dirname, '../templates');

const seoFiles = [
	'jsx/src/includes/seo.tsx',
	'jsx-css-modules/src/includes/seo.tsx',
	'jsx-postcss/src/includes/seo.tsx',
	'react-postcss/src/includes/seo.tsx',
	'radiant/src/includes/seo.tsx',
	'react/src/includes/seo.tsx',
	'react-shadcn/src/includes/seo.tsx',
	'react-better-auth/src/includes/seo.tsx',
	'eco-commerce/src/includes/seo.tsx',
	'blog-jsx/src/includes/seo.tsx',
	'blog-react/src/includes/seo.tsx',
	'solid/src/includes/seo.tsx',
	'blog-solid/src/includes/seo.tsx',
	'lit-jsx/src/includes/seo.kita.tsx',
	'ecoshop/src/includes/seo.tsx',
];

const configFiles = [
	'jsx/eco.config.ts',
	'html/eco.config.ts',
	'radiant/eco.config.ts',
	'react/eco.config.ts',
	'solid/eco.config.ts',
	'react-shadcn/eco.config.ts',
	'blog-jsx/eco.config.ts',
	'blog-react/eco.config.ts',
	'blog-solid/eco.config.ts',
	'docs-starter/eco.config.ts',
	'blog-jsx/app.ts',
	'blog-react/app.ts',
	'ecoshop/eco.config.ts',
	'ecoshop/app.ts',
];

const read = (relativePath: string) => readFileSync(path.join(templatesRoot, relativePath), 'utf8');

describe('official template contracts', () => {
	afterEach(() => {
		vi.unstubAllEnvs();
	});

	test('the getting-started skill reference names every official template id', () => {
		const manifest = readTemplateManifest();
		const reference = readFileSync(
			path.resolve(
				import.meta.dirname,
				'../apps/docs/src/agent-skills/building-with-ecopages/reference/getting-started.md',
			),
			'utf8',
		);
		const named = new Set(
			[...reference.matchAll(/`([a-z0-9-]+)`|--template ([a-z0-9-]+)/gu)].map((match) => match[1] ?? match[2]),
		);

		assert.deepEqual(
			manifest.templates.map((template) => template.id).filter((id) => !named.has(id)),
			[],
		);
	});

	/**
	 * @remarks
	 * `electrobun prepare` downloads the devkit, so the test writes the part of its tsconfig that matters: a `baseUrl`,
	 * which TypeScript 7 rejects, beside `paths` relative to the devkit. An empty `@types/bun` stands in for the one the
	 * template's `types` names.
	 */
	test(
		'the electrobun desktop code type-checks against the tsconfig Electrobun generates',
		{ timeout: 30_000 },
		() => {
			const templateDir = path.join(templatesRoot, 'electrobun');
			const projectDir = realpathSync(mkdtempSync(path.join(tmpdir(), 'electrobun-desktop-')));
			try {
				const write = (file: string, contents: string) => {
					mkdirSync(path.dirname(path.join(projectDir, file)), { recursive: true });
					writeFileSync(path.join(projectDir, file), contents);
				};
				mkdirSync(path.join(projectDir, 'desktop'));
				for (const file of ['tsconfig.json', 'desktop/tsconfig.json'])
					copyFileSync(path.join(templateDir, file), path.join(projectDir, file));
				write(
					'.hutch/devkit/tsconfig.json',
					'{ "compilerOptions": { "baseUrl": ".", "paths": { "electrobun/main": ["./api/main.ts"] } } }',
				);
				write('.hutch/devkit/api/main.ts', 'export const title: string = "Workspace";\n');
				write('node_modules/@types/bun/index.d.ts', 'export {};\n');
				write('electrobun.config.ts', 'export default {};\n');
				write(
					'desktop/main.ts',
					`import { title } from 'electrobun/main';\nexport const wrong: number = title;\n`,
				);

				const tsc = path.resolve(import.meta.dirname, '../node_modules/typescript/bin/tsc');
				const { stdout } = spawnSync(
					process.execPath,
					[tsc, '-p', 'desktop/tsconfig.json', '--pretty', 'false'],
					{
						cwd: projectDir,
						encoding: 'utf8',
					},
				);

				assert.deepEqual(stdout.match(/^.*error TS\d+/gmu), ['desktop/main.ts(2,14): error TS2322']);
			} finally {
				rmSync(projectDir, { recursive: true, force: true });
			}
		},
	);

	test('counters serialize count as an attribute', () => {
		for (const file of ['jsx/src/components/counter.tsx', 'radiant/src/components/radiant-counter.tsx']) {
			const source = read(file);
			assert.doesNotMatch(source, /<[a-z]+-counter count=\{/u, `${file} binds count as a property`);
			assert.match(source, /<[a-z]+-counter attr:count=\{count\}/u, `${file} must use attr:count`);
		}
	});

	test('canonical links are the Page URL under the app basePath, not an origin joined by hand', () => {
		for (const file of seoFiles) {
			const source = read(file);
			assert.doesNotMatch(source, /process\.env\.ECOPAGES_BASE_URL\}\//u, `${file} concatenates the raw env`);
			assert.match(
				source,
				/toAbsoluteUrl\(toPagePath\(url\)\)/u,
				`${file} must build canonicals with toAbsoluteUrl`,
			);
			assert.match(
				source,
				/url\?\.startsWith\('\/'\) && !url\.startsWith\('\/\/'\) \? toAbsoluteUrl\(toPagePath\(url\)\) : url/u,
				`${file} must keep an absolute metadata url as written`,
			);
		}
	});

	test('canonical links preserve absolute metadata and spell Site Paths under the Base Path', async () => {
		vi.stubEnv('__ECOPAGES_BASE_PATH__', '/site');
		vi.stubEnv('__ECOPAGES_BASE_URL__', 'https://example.com');
		const { Seo } = await import('../templates/react/src/includes/seo.tsx');
		const { renderToStaticMarkup } = createRequire(path.join(templatesRoot, 'react/package.json'))(
			'react-dom/server',
		);
		const canonical = (url: string) => renderToStaticMarkup(Seo({ title: 'Test', description: 'Test', url }));
		assert.match(canonical('/guide'), /rel="canonical" href="https:\/\/example.com\/site\/guide\/"/u);
		assert.match(
			canonical('https://other.example/post?x=1'),
			/rel="canonical" href="https:\/\/other.example\/post\?x=1"/u,
		);
	});

	test('react-better-auth redirects a signed-out request with a path-only Location', async () => {
		vi.stubEnv('__ECOPAGES_BASE_PATH__', '/site');
		const { flattenMiddleware } = await import('../packages/core/src/middleware/create-middleware.ts');
		const { authMiddleware } = await import('../templates/react-better-auth/src/handlers/auth.server.ts');
		const ctx = { request: new Request('http://localhost:3000/site/dashboard/'), locals: {} };
		const [guard] = flattenMiddleware<typeof ctx>([authMiddleware]);
		const response = await guard!(ctx, async () => assert.fail('Unexpected authenticated request'));
		assert.equal(response.status, 302);
		assert.equal(response.headers.get('Location'), '/site/login/');
	});

	test('site-origin modules export the origin without a trailing slash, and no URL joining helper', async () => {
		vi.stubEnv('ECOPAGES_BASE_URL', 'https://example.com/');
		for (const file of seoFiles) {
			const helperPath = path.join(templatesRoot, file.split('/')[0]!, 'src/lib/site-origin.ts');
			assert.ok(existsSync(helperPath), `${helperPath} is missing`);
			vi.resetModules();
			const helper = (await import(/* @vite-ignore */ pathToFileURL(helperPath).href)) as Record<string, unknown>;
			assert.equal(helper.siteOrigin, 'https://example.com');
			assert.equal(helper.absoluteUrl, undefined, `${helperPath} still exports absoluteUrl`);
		}
	});

	test.each(['blog-jsx', 'blog-react', 'blog-solid'])(
		'%s RSS links percent-encode a decoded slug under the basePath, as the static export does',
		async (template) => {
			vi.stubEnv('__ECOPAGES_BASE_PATH__', '/site');
			vi.stubEnv('__ECOPAGES_BASE_URL__', 'https://example.com');
			const { default: feed } = await import(
				/* @vite-ignore */ pathToFileURL(path.join(templatesRoot, template, 'src/pages/rss.xml.file.ts')).href
			);
			const xml = feed.content();
			assert.match(xml, /<link>https:\/\/example\.com\/site\/<\/link>/u);
			assert.match(xml, /<link>https:\/\/example\.com\/site\/posts\/100%25\/<\/link>/u);
		},
	);

	test.each(['blog-jsx', 'blog-react', 'blog-solid'])(
		'%s home cards percent-encode a post slug in its link',
		(template) => {
			assert.match(
				read(`${template}/src/pages/index.tsx`),
				/withBasePath\(`\/posts\/\$\{encodeURIComponent\(post\.slug\)\}\/`\)/u,
			);
		},
	);

	test('react-better-auth joins its redirect paths to an origin without a trailing slash', () => {
		assert.match(
			read('react-better-auth/src/lib/auth.server.ts'),
			/const baseUrl = \(process\.env\.BETTER_AUTH_URL[^)]*\)\.replace\(\s*\/\\\/\+\$\/u,\s*''/u,
		);
	});

	test('browser targets start at Chrome 112, the first that builds a GET form query with its submitter', () => {
		const targets = readTemplateManifest()
			.templates.flatMap((template) => [
				path.join(template.id, 'eco.config.ts'),
				path.join(template.id, 'app', 'eco.config.ts'),
			])
			.filter((file) => existsSync(path.join(templatesRoot, file)))
			.flatMap((file) =>
				[...read(file).matchAll(/chrome >= (\d+)/gu)].map((match) => ({ file, version: Number(match[1]) })),
			);

		assert.ok(targets.length > 0);
		assert.deepEqual(
			targets.filter((target) => target.version < 112),
			[],
		);
	});

	test('app roots come from the working directory, not the bundled module location', () => {
		for (const file of configFiles) {
			assert.doesNotMatch(
				read(file),
				/import\.meta\.dirname/u,
				`${file} derives the app root from import.meta.dirname`,
			);
		}
	});

	test('every template entry builds from its eco.config.ts, with no inline config the ecopages CLI would refuse', () => {
		const entries = readTemplateManifest().templates.map((template) =>
			existsSync(path.join(templatesRoot, template.id, 'app.ts'))
				? path.join(template.id, 'app.ts')
				: path.join(template.id, 'app', 'app.ts'),
		);
		assert.ok(entries.length > 0);
		for (const entry of entries) {
			assert.ok(
				existsSync(path.join(templatesRoot, path.dirname(entry), 'eco.config.ts')),
				`${entry} has no eco.config.ts`,
			);
			assert.doesNotMatch(
				read(entry),
				/createApp\(\s*\{[^}]*\b(?:userConfig|configFile)\b/su,
				`${entry} passes an inline config`,
			);
		}
	});

	test('the better-auth client loads on a server whose DOM defines a window without a location', async () => {
		vi.stubGlobal('window', {});
		const { authClient } = await import('../templates/react-better-auth/src/lib/auth-client.ts');
		assert.ok(authClient);
	});

	test('the better-auth client of the agent skill evaluates on a server whose DOM defines a window without a location', () => {
		vi.stubGlobal('window', {});
		const guide = readFileSync(
			path.resolve(templatesRoot, '../apps/docs/src/agent-skills/building-with-ecopages/reference/full-stack.md'),
			'utf8',
		);
		const options = /createAuthClient\((\{.*?\})\);/su.exec(guide)?.[1];
		assert.ok(options, 'the guide shows no createAuthClient() call');
		assert.deepEqual(new Function(`return (${options});`)(), { baseURL: '' });
	});
});
