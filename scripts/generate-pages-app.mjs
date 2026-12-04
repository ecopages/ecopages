#!/usr/bin/env node
/**
 * Writes a reproducible Kita app with many Pages, the scale fixture of the dev benchmarks.
 *
 * @remarks
 * The app has `--pages` Pages (default 1000) in sections of 100, at `/s<section>/p<page>`, each rendered in one
 * shared Layout with one shared component, and a stylesheet on each. An index Page at `/` links every Page, so a
 * crawl from `/` reaches them all. The config imports `src/lib/site.ts`, a file whose edit restarts dev.
 *
 * The app goes to `<os temp dir>/ecopages-generated-<pages>-<checkout id>` unless `--out` names a folder, outside the repo so no
 * workspace tool sees it. Writing again leaves files whose content is already right untouched, so regenerating
 * between runs changes nothing on disk. `node_modules` links each package the app imports to the real folder that
 * {@link DEPENDENCY_SOURCE} resolves it to; a link that points anywhere else, such as another checkout's copy, is made
 * again.
 *
 * Usage: `node scripts/generate-pages-app.mjs [--pages 1000] [--out <dir>]`; prints the app folder.
 */
import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';
import { fileSystem } from '../packages/file-system/src/index.ts';
import { path } from '../packages/file-system/src/path.ts';

const repoRoot = path.dirname(path.dirname(path.fromFileUrl(import.meta.url)));

/**
 * Names this checkout in the default output folder, so checkouts benched side by side never share an app whose links
 * name the other's packages.
 */
const CHECKOUT_ID = createHash('sha256').update(repoRoot).digest('hex').slice(0, 8);

/** Workspace app whose `node_modules` holds {@link DEPENDENCIES}. */
const DEPENDENCY_SOURCE = path.join(repoRoot, 'e2e/fixtures/module-identity');

/**
 * The packages the generated app imports, each linked to its real folder.
 *
 * @remarks
 * Each link points at the package's real path, not at {@link DEPENDENCY_SOURCE}'s `node_modules`: pnpm's own links
 * inside that folder may be relative, and on Windows a relative link reached through another link resolves from the
 * wrong place.
 */
const DEPENDENCIES = ['@ecopages/core', '@ecopages/kitajs', '@kitajs/html'];

const PAGES_PER_SECTION = 100;

/** Route of the Page at `index`, such as `/s00/p0000`. */
export function generatedPageRoute(index) {
	const section = String(Math.floor(index / PAGES_PER_SECTION)).padStart(2, '0');
	return `/s${section}/p${String(index).padStart(4, '0')}`;
}

function pageSource(index) {
	const id = String(index).padStart(4, '0');
	return `import { eco } from '@ecopages/core';
import { Card } from '@/components/card.kita';
import { BaseLayout } from '@/layouts/base-layout.kita';

export default eco.page({
	layout: BaseLayout,
	dependencies: {
		components: [Card],
		stylesheets: ['./page.css'],
	},
	metadata: () => ({ title: 'Generated page ${id}' }),
	render: () => (
		<article class="generated-page">
			<h1>Generated page ${id}</h1>
			<Card title="Card of page ${id}" />
		</article>
	),
});
`;
}

function indexSource(pages) {
	const links = Array.from({ length: pages }, (_, index) => {
		const route = generatedPageRoute(index);
		return `\t\t\t\t<li>\n\t\t\t\t\t<a href="${route}">${route}</a>\n\t\t\t\t</li>`;
	}).join('\n');
	return `import { eco } from '@ecopages/core';
import { BaseLayout } from '@/layouts/base-layout.kita';

export default eco.page({
	layout: BaseLayout,
	metadata: () => ({ title: 'Generated pages' }),
	render: () => (
		<nav>
			<ul>
${links}
			</ul>
		</nav>
	),
});
`;
}

function appFiles(pages) {
	const files = {
		'package.json': `${JSON.stringify(
			{
				name: `ecopages-generated-${pages}`,
				private: true,
				type: 'module',
				devDependencies: {
					'@ecopages/core': 'workspace:*',
					'@ecopages/kitajs': 'workspace:*',
					'@kitajs/html': '^4.2.13',
				},
			},
			null,
			'\t',
		)}\n`,
		'tsconfig.json': `${JSON.stringify(
			{
				compilerOptions: {
					jsx: 'react-jsx',
					jsxImportSource: '@kitajs/html',
					module: 'ESNext',
					moduleResolution: 'bundler',
					target: 'ES2024',
					strict: true,
					skipLibCheck: true,
					verbatimModuleSyntax: true,
					paths: { '@/*': ['./src/*'] },
				},
			},
			null,
			'\t',
		)}\n`,
		'eco.config.ts': `import { defineConfig } from '@ecopages/core/config';
import { kitajsPlugin } from '@ecopages/kitajs';
import { SITE_ORIGIN } from './src/lib/site';

export default defineConfig({
	rootDir: import.meta.dirname,
	baseUrl: process.env.ECOPAGES_BASE_URL ?? SITE_ORIGIN,
	integrations: [kitajsPlugin()],
});
`,
		'app.ts': `import { createApp } from '@ecopages/core/create-app';

const app = await createApp();

await app.start();
`,
		'src/lib/site.ts': `export const SITE_ORIGIN = 'http://localhost:3000';
`,
		'src/includes/html.kita.tsx': `import type { HtmlTemplateProps } from '@ecopages/core';
import { eco } from '@ecopages/core';

export default eco.html({
	render: ({ children, headContent, metadata }: HtmlTemplateProps) => (
		<html lang="en">
			<head>
				<meta charset="UTF-8" />
				<title>{metadata.title}</title>
				{headContent as 'safe'}
			</head>
			<body>{children as 'safe'}</body>
		</html>
	),
});
`,
		'src/layouts/base-layout.kita.tsx': `import { eco } from '@ecopages/core';

export const BaseLayout = eco.layout({
	dependencies: {
		stylesheets: ['./base-layout.css'],
	},
	render: ({ children }) => (
		<div class="base-layout">
			<header class="base-layout__header">Generated layout baseline</header>
			<main>{children as 'safe'}</main>
		</div>
	),
});
`,
		'src/layouts/base-layout.css': `.base-layout {
	font-family: system-ui, sans-serif;
	margin: 0 auto;
	max-width: 48rem;
}
`,
		'src/components/card.kita.tsx': `import { eco } from '@ecopages/core';

export const Card = eco.component<{ title: string }>({
	dependencies: {
		stylesheets: ['./card.css'],
	},
	render: ({ title }) => <section class="card">{title}</section>,
});
`,
		'src/components/card.css': `.card {
	border: 1px solid #ccc;
	padding: 1rem;
}
`,
		'src/pages/index.kita.tsx': indexSource(pages),
	};
	for (let index = 0; index < pages; index += 1) {
		const route = generatedPageRoute(index);
		files[`src/pages${route}.kita.tsx`] = pageSource(index);
		files[`src/pages${path.dirname(route)}/page.css`] = `.generated-page {\n\tpadding: 1rem;\n}\n`;
	}
	return files;
}

/**
 * Writes the app and returns its folder.
 *
 * @param {{ pages?: number, outDir?: string }} [options]
 * @returns {string}
 */
export function generatePagesApp({ pages = 1000, outDir } = {}) {
	if (!Number.isInteger(pages) || pages < 1) throw new Error(`--pages must be a positive integer, got ${pages}`);
	const appDir = outDir
		? path.resolve(outDir)
		: path.join(fileSystem.tempDir(), `ecopages-generated-${pages}-${CHECKOUT_ID}`);
	for (const [relativePath, contents] of Object.entries(appFiles(pages))) {
		const filePath = path.join(appDir, relativePath);
		if (fileSystem.exists(filePath) && fileSystem.readFileSync(filePath) === contents) continue;
		fileSystem.write(filePath, contents);
	}
	for (const dependency of DEPENDENCIES) {
		const linkPath = path.join(appDir, 'node_modules', dependency);
		const target = fileSystem.realpath(path.join(DEPENDENCY_SOURCE, 'node_modules', dependency));
		if (fileSystem.exists(linkPath) && fileSystem.realpath(linkPath) === target) continue;
		fileSystem.remove(linkPath);
		fileSystem.ensureDir(path.dirname(linkPath));
		fileSystem.linkDirectory(target, linkPath);
	}
	return appDir;
}

if (path.fromNative(process.argv[1] ?? '') === path.fromFileUrl(import.meta.url)) {
	const { values } = parseArgs({ options: { pages: { type: 'string', default: '1000' }, out: { type: 'string' } } });
	console.log(generatePagesApp({ pages: Number(values.pages), outDir: values.out }));
}
