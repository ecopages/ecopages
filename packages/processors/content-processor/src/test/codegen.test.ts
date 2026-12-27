import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { path } from '@ecopages/file-system/path';
import type { EcoComponent } from '@ecopages/core';
import type { ContentCollectionLoader } from '../types.ts';
import {
	renderCollectionComponentsModule,
	renderCollectionBrowserModule,
	renderCollectionEntriesModule,
	renderVirtualModuleTypes,
} from '../codegen.ts';

const appTypesContext = { specifierOf: (file: string) => `entry-relative:${file}` };

describe('codegen', () => {
	test('renderCollectionEntriesModule emits metadata accessors without MDX imports', () => {
		const output = renderCollectionEntriesModule('docs', [
			{
				title: 'Intro',
				description: 'Welcome',
				slug: 'intro',
				segments: ['intro'],
			},
		]);

		expect(output).not.toContain('import docs_intro from');
		expect(output).toContain("import { HttpError } from '@ecopages/core/errors'");
		expect(output).toContain('export const entries = [');
		expect(output).toContain('export function getEntryBySegments(segments: string[])');
		expect(output).toContain('throw HttpError.NotFound(`Unknown content entry: ${slug}`)');
		expect(output).not.toContain('getComponent');
	});

	test('renderCollectionEntriesModule imports each image once, for the entries that name it', () => {
		const output = renderCollectionEntriesModule(
			'posts',
			[
				{ title: 'A', cover: './plant.jpg', slug: 'a', segments: ['a'] },
				{ title: 'B', cover: './plant.jpg', slug: 'b', segments: ['b'] },
				{ title: 'C', slug: 'c', segments: ['c'] },
			],
			new Map([
				['a', { cover: '../plant.jpg' }],
				['b', { cover: '../plant.jpg' }],
			]),
		);

		expect(output.match(/^import .*$/gmu)).toEqual([
			"import { HttpError } from '@ecopages/core/errors';",
			'import image0 from "../plant.jpg";',
		]);
		expect(output).toContain('"title":"A","cover":image0,');
		expect(output).toContain('"title":"B","cover":image0,');
		expect(output).not.toContain('"./plant.jpg"');
	});

	test('renderVirtualModuleTypes types the image fields as imported images', () => {
		const output = renderVirtualModuleTypes(
			{ posts: { entryType: '@acme/posts#Post', images: ['cover'] } },
			appTypesContext,
		);

		expect(output).toContain(
			`WithImages<import("@acme/posts").Post, "cover", import('@ecopages/image-processor/attributes').ImageSource>`,
		);
	});

	test('renderCollectionComponentsModule emits lazy MDX loaders, attach helper, and async getComponent', () => {
		const output = renderCollectionComponentsModule('docs', '/tmp/cache', '/app', [
			{
				entry: {
					title: 'Intro',
					description: 'Welcome',
					slug: 'intro',
					segments: ['intro'],
				},
				filePath: '/app/src/content/docs/intro.mdx',
			},
		]);

		expect(output).toContain(
			'["intro", { sourceFile: "src/content/docs/intro.mdx", load: () => import("../../app/src/content/docs/intro.mdx") }],',
		);
		expect(output).not.toContain('import * as docs_intro_module from');
		expect(output).toContain('function attachMdxExports(module: ContentMdxModule, sourceFile: string)');
		expect(output).toContain('const componentCache = new Map');
		expect(output).toContain('const componentLoadPromises = new Map');
		expect(output).toContain("import type { EcoComponent, PageDependenciesResult } from '@ecopages/core';");
		expect(output).toContain('component.config = module.config');
		expect(output).not.toContain('bindComponentIdentity');
		expect(output).not.toContain('attachDiscoveredDependencies');
		expect(output).not.toContain('getComponentIdentity');
		expect(output).toContain("import { HttpError } from '@ecopages/core/errors'");
		expect(output).toContain('throw HttpError.NotFound(`Unknown content entry: ${slug}`)');
		expect(output).toContain('export async function getComponent(slug: string)');
		expect(output).toContain('export async function getEntryDependencies(slug: string)');
		expect(output).toContain('export const loadComponent = Object.assign((slug: string) => getComponent(slug), {');
		expect(output).toContain('collection: "docs",');
		expect(output).toContain("import { invokeContentEntry } from '@ecopages/content-processor/ownership'");
		expect(output).toContain('components: [component]');
		expect(output).not.toContain('...dependencies');
		expect(output).not.toContain('ownerFile');
		expect(output).not.toContain('export const entries');
	});

	test('renderCollectionBrowserModule emits one coalesced dynamic loader per entry', () => {
		const output = renderCollectionBrowserModule('docs', '/tmp/cache', '/app', [
			{
				entry: { title: 'Intro', description: 'Welcome', slug: 'intro', segments: ['intro'] },
				filePath: '/app/src/content/docs/intro.mdx',
			},
		]);

		expect(output).toContain('load: () => import("../../app/src/content/docs/intro.mdx")');
		expect(output).toContain('export const loadComponent = Object.assign(loadEntry, { collection: "docs" });');
		expect(output).toContain('return Promise.reject(HttpError.NotFound(');
		expect(output).toContain('const componentLoadPromises = new Map');
		expect(output).toContain('attachMdxExports(module, source.sourceFile)');
		expect(output).toContain("import type { EcoComponent } from '@ecopages/core'");
		expect(output).not.toContain('bindComponentIdentity');
		expect(output).not.toContain('getEntryDependencies');
		expect(output).not.toContain('getComponentRenderContext');
		expect(output).not.toContain('$$typeof');
	});

	test('renderVirtualModuleTypes names an app entry type by the specifier core gives for its file', () => {
		const output = renderVirtualModuleTypes(
			{ docs: { entryType: './src/content/docs-schema#DocsFrontmatter' } },
			appTypesContext,
		);

		expect(output).toContain(
			'export type Entry = ContentEntry<import("entry-relative:./src/content/docs-schema").DocsFrontmatter>;',
		);
	});

	test('renderVirtualModuleTypes keeps a package entry type as written', () => {
		const output = renderVirtualModuleTypes(
			{ docs: { entryType: '@ecopages/docs-kit/config#DocsFrontmatter' } },
			appTypesContext,
		);

		expect(output).toContain('ContentEntry<import("@ecopages/docs-kit/config").DocsFrontmatter>');
	});

	test('renderVirtualModuleTypes declares entries and server modules per collection', () => {
		const output = renderVirtualModuleTypes(
			{ docs: {}, blog: { entryType: './src/content/blog-schema#BlogFrontmatter' } },
			appTypesContext,
		);
		expect(output).toContain('declare module "ecopages:content/docs"');
		expect(output).toContain('declare module "ecopages:content/docs/server"');
		expect(output).toContain('declare module "ecopages:content/docs/component"');
		expect(output).toContain('export const loadComponent: ContentCollectionLoader;');
		expect(output).toContain('/** @throws HttpError 404 when the slug is not in the collection. */');
		expect(output).toContain('export function getEntryDependencies(slug: string): Promise<PageDependenciesResult>');
		expect(output).not.toContain('/browser"');
		expect(output).toContain('declare module "ecopages:content/blog"');
		expect(output).toContain('declare module "ecopages:content/blog/server"');
		expect(output).toContain("import type { ContentEntry } from '@ecopages/content-processor/types'");
		expect(output).toContain('export type Entry = ContentEntry<Record<string, unknown>>;');
		expect(output).toContain('ContentEntry<import("entry-relative:./src/content/blog-schema").BlogFrontmatter>');
	});

	test('fallback content-virtual-modules.d.ts separates server and component wildcards and omits them from catch-all', async () => {
		const { readFileSync } = await import('node:fs');
		const dtsContent = readFileSync(
			path.resolve(path.dirname(path.fromFileUrl(import.meta.url)), '../content-virtual-modules.d.ts'),
			'utf-8',
		);

		const serverIndex = dtsContent.indexOf("declare module 'ecopages:content/*/server'");
		const componentIndex = dtsContent.indexOf("declare module 'ecopages:content/*/component'");
		const catchAllIndex = dtsContent.indexOf("declare module 'ecopages:content/*'");

		expect(serverIndex).toBeGreaterThan(-1);
		expect(componentIndex).toBeGreaterThan(-1);
		expect(catchAllIndex).toBeGreaterThan(-1);
		expect(serverIndex).toBeLessThan(catchAllIndex);
		expect(componentIndex).toBeLessThan(catchAllIndex);

		const catchAllBlock = dtsContent.slice(catchAllIndex);
		expect(catchAllBlock).toContain('export const entries: readonly Entry[];');
		expect(catchAllBlock).toContain('export function getEntry(slug: string): Entry;');
		expect(catchAllBlock).not.toContain('getComponent');
		expect(catchAllBlock).not.toContain('loadComponent');
		expect(catchAllBlock).not.toContain('getEntryDependencies');
	});

	test('attachMdxExports assigns loader-attributed config by reference and does not re-bind', () => {
		const output = renderCollectionComponentsModule('docs', '/tmp/cache', '/app', [
			{
				entry: { title: 'Intro', description: 'Welcome', slug: 'intro', segments: ['intro'] },
				filePath: '/app/src/content/docs/intro.mdx',
			},
		]);

		expect(output).toContain('if (!module.config.identity)');
		expect(output).toContain('component.config = module.config');
		expect(output).not.toContain('bindComponentIdentity(');
		expect(output).not.toContain('attachDiscoveredDependencies(');
		expect(output).not.toContain('{ ...component.config');
	});

	test('server module hands owned MDX entries to their owning renderer through the foreign-child queue', () => {
		const output = renderCollectionComponentsModule('docs', '/tmp/cache', '/app', [
			{
				entry: { title: 'Intro', description: 'Welcome', slug: 'intro', segments: ['intro'] },
				filePath: '/app/src/content/docs/intro.mdx',
			},
		]);

		expect(output).toContain("import { invokeContentEntry } from '@ecopages/content-processor/ownership'");
		expect(output).toContain(
			'invokeContentEntry(\n\t\t\t\tsourceFile,\n\t\t\t\tmodule.config?.identity?.integration,\n\t\t\t\tcomponent,\n\t\t\t\tPage,\n\t\t\t\tprops,\n\t\t\t)',
		);
		expect(output).not.toContain('$$typeof');
		expect(output).not.toContain('getComponentRenderContext');
	});
});

describe('attachMdxExports ownership guard', () => {
	test('throws for mismatched lanes, skips async invocation in a foreign lane, and passes in the owning lane', async () => {
		const { runWithComponentRenderContext } = await import('@ecopages/core/integration');

		const tempDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'ecopages-codegen-')));
		mkdirSync(path.join(tempDir, 'node_modules', '@ecopages'), { recursive: true });
		const packageRoot = path.join(path.dirname(path.fromFileUrl(import.meta.url)), '..', '..');
		symlinkSync(packageRoot, path.join(tempDir, 'node_modules', '@ecopages', 'content-processor'), 'dir');
		symlinkSync(
			path.fromNative(realpathSync(path.join(packageRoot, 'node_modules', '@ecopages', 'core'))),
			path.join(tempDir, 'node_modules', '@ecopages', 'core'),
			'dir',
		);
		const cacheDir = path.join(tempDir, 'cache');
		mkdirSync(cacheDir, { recursive: true });
		mkdirSync(path.join(tempDir, 'src'), { recursive: true });

		const reactEntryPath = path.join(tempDir, 'src', 'intro.react.mjs');
		const hostEntryPath = path.join(tempDir, 'src', 'intro.host.mjs');
		const asyncEntryPath = path.join(tempDir, 'src', 'intro.async.mjs');
		writeFileSync(
			reactEntryPath,
			[
				'export default () => "react-entry";',
				"export const config = { identity: { id: 'intro-react', file: '/app/src/content/docs/intro.react.mdx', integration: 'react' } };",
				'',
			].join('\n'),
		);
		writeFileSync(
			hostEntryPath,
			[
				'export default () => "host-entry";',
				"export const config = { identity: { id: 'intro-host', file: '/app/src/content/docs/intro.mdx', integration: 'ecopages-jsx' } };",
				'',
			].join('\n'),
		);
		writeFileSync(
			asyncEntryPath,
			[
				'export default async () => {',
				"\tthrow new Error('async-component-ran');",
				'};',
				"export const config = { identity: { id: 'intro-async', file: '/app/src/content/docs/intro.async.mdx', integration: 'react' } };",
				'',
			].join('\n'),
		);

		const serverModule = renderCollectionComponentsModule('docs', cacheDir, tempDir, [
			{
				entry: { title: 'Intro React', description: 'Welcome', slug: 'intro-react', segments: ['intro-react'] },
				filePath: reactEntryPath,
			},
			{
				entry: { title: 'Intro Host', description: 'Welcome', slug: 'intro-host', segments: ['intro-host'] },
				filePath: hostEntryPath,
			},
			{
				entry: { title: 'Intro Async', description: 'Welcome', slug: 'intro-async', segments: ['intro-async'] },
				filePath: asyncEntryPath,
			},
		]);
		const serverModulePath = path.join(cacheDir, 'docs.server.mts');
		writeFileSync(serverModulePath, serverModule);

		try {
			const loaded = (await import(serverModulePath)) as {
				getComponent: (slug: string) => Promise<EcoComponent<Record<string, unknown>>>;
				loadComponent: ContentCollectionLoader;
			};
			expect(loaded.loadComponent.collection).toBe('docs');
			const reactComponent = await loaded.getComponent('intro-react');
			const hostComponent = await loaded.getComponent('intro-host');
			const asyncComponent = await loaded.getComponent('intro-async');
			const render = (component: EcoComponent<Record<string, unknown>>) =>
				(component as unknown as (props: Record<string, unknown>) => Promise<unknown> | unknown)({});

			await expect(
				runWithComponentRenderContext({ currentIntegration: 'ecopages-jsx' }, async () =>
					render(reactComponent),
				),
			).rejects.toThrow(/owned by the "react" integration/);

			await expect(
				runWithComponentRenderContext({ currentIntegration: 'react' }, async () => render(hostComponent)),
			).rejects.toThrow(/owned by the "ecopages-jsx" integration/);

			await expect(
				runWithComponentRenderContext({ currentIntegration: 'ecopages-jsx' }, async () =>
					render(asyncComponent),
				),
			).rejects.toThrow(/owned by the "react" integration/);
			await expect(
				runWithComponentRenderContext({ currentIntegration: 'react' }, async () => render(asyncComponent)),
			).rejects.toThrow(/async-component-ran/);

			await expect(
				runWithComponentRenderContext({ currentIntegration: 'react' }, async () => render(reactComponent)),
			).resolves.toEqual({ value: 'react-entry' });
			await expect(
				runWithComponentRenderContext({ currentIntegration: 'ecopages-jsx' }, async () =>
					render(hostComponent),
				),
			).resolves.toEqual({ value: 'host-entry' });

			expect(await render(reactComponent)).toBe('react-entry');

			expect(await loaded.loadComponent('intro-react')).toBe(reactComponent);
			await expect(
				runWithComponentRenderContext({ currentIntegration: 'ecopages-jsx' }, async () =>
					render(await loaded.loadComponent('intro-react')),
				),
			).rejects.toThrow(/owned by the "react" integration/);
			await expect(loaded.loadComponent('missing')).rejects.toMatchObject({
				status: 404,
				message: 'Unknown content entry: missing',
			});
		} finally {
			rmSync(tempDir, { force: true, recursive: true });
		}
	});
});

describe('generated browser loader', () => {
	test('loads an entry once for concurrent callers and rejects an unknown slug with NotFound', async () => {
		const tempDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'ecopages-codegen-browser-')));
		mkdirSync(path.join(tempDir, 'node_modules', '@ecopages'), { recursive: true });
		const packageRoot = path.join(path.dirname(path.fromFileUrl(import.meta.url)), '..', '..');
		symlinkSync(
			path.fromNative(realpathSync(path.join(packageRoot, 'node_modules', '@ecopages', 'core'))),
			path.join(tempDir, 'node_modules', '@ecopages', 'core'),
			'dir',
		);
		const cacheDir = path.join(tempDir, 'cache');
		mkdirSync(cacheDir, { recursive: true });
		const entryPath = path.join(tempDir, 'intro.mjs');
		writeFileSync(entryPath, 'export default () => "browser-entry";\n');

		const browserModulePath = path.join(cacheDir, 'docs.browser.mts');
		writeFileSync(
			browserModulePath,
			renderCollectionBrowserModule('docs', cacheDir, tempDir, [
				{
					entry: { title: 'Intro', description: 'Welcome', slug: 'intro', segments: ['intro'] },
					filePath: entryPath,
				},
			]),
		);

		try {
			const loaded = (await import(browserModulePath)) as { loadComponent: ContentCollectionLoader };
			expect(loaded.loadComponent.collection).toBe('docs');

			const first = loaded.loadComponent('intro');
			expect(loaded.loadComponent('intro')).toBe(first);
			const component = await first;
			expect((component as unknown as () => unknown)()).toBe('browser-entry');

			const missing = loaded.loadComponent('missing');
			await expect(missing).rejects.toMatchObject({ status: 404, message: 'Unknown content entry: missing' });
		} finally {
			rmSync(tempDir, { force: true, recursive: true });
		}
	});
});

describe('generated lookups by slug', () => {
	const inherited = ['constructor', 'toString', '__proto__'];
	let rootDir: string;

	beforeAll(() => {
		rootDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'ecopages-codegen-slugs-')));
		const packageRoot = path.join(path.dirname(path.fromFileUrl(import.meta.url)), '..', '..');
		const scope = path.join(rootDir, 'node_modules', '@ecopages');
		mkdirSync(scope, { recursive: true });
		mkdirSync(path.join(rootDir, 'cache'));
		symlinkSync(packageRoot, path.join(scope, 'content-processor'), 'dir');
		symlinkSync(
			path.fromNative(realpathSync(path.join(packageRoot, 'node_modules', '@ecopages', 'core'))),
			path.join(scope, 'core'),
			'dir',
		);
	});

	afterAll(() => rmSync(rootDir, { force: true, recursive: true }));

	/** Writes one entry per slug and loads the three modules generated for them. */
	async function loadCollection(name: string, slugs: string[]) {
		const entrySources = slugs.map((slug, index) => ({
			entry: { slug, segments: slug.split('/') },
			filePath: path.join(rootDir, name, `${index}.mjs`),
		}));
		mkdirSync(path.join(rootDir, name), { recursive: true });
		for (const { entry, filePath } of entrySources) {
			writeFileSync(
				filePath,
				`export default () => ${JSON.stringify(entry.slug)};\nexport const config = { identity: { id: 'x', file: 'x', integration: 'test' } };\n`,
			);
		}
		const load = async <T>(file: string, source: string): Promise<T> => {
			const modulePath = path.join(rootDir, 'cache', `${name}.${file}.mts`);
			writeFileSync(modulePath, source);
			return (await import(modulePath)) as T;
		};
		return {
			entries: await load<{ getEntry: (slug: string) => { slug: string } }>(
				'entries',
				renderCollectionEntriesModule(
					name,
					entrySources.map(({ entry }) => entry),
				),
			),
			server: await load<{ loadComponent: ContentCollectionLoader }>(
				'server',
				renderCollectionComponentsModule(name, path.join(rootDir, 'cache'), rootDir, entrySources),
			),
			browser: await load<{ loadComponent: ContentCollectionLoader }>(
				'browser',
				renderCollectionBrowserModule(name, path.join(rootDir, 'cache'), rootDir, entrySources),
			),
		};
	}

	test.each(inherited)('answers 404 for "%s", a property every object inherits', async (slug) => {
		const { entries, server, browser } = await loadCollection('inherited', ['intro']);
		const notFound = expect.objectContaining({ status: 404, message: `Unknown content entry: ${slug}` });

		expect(() => entries.getEntry(slug)).toThrow(notFound);
		await expect(server.loadComponent(slug)).rejects.toEqual(notFound);
		await expect(browser.loadComponent(slug)).rejects.toEqual(notFound);
	});

	test('finds entries whose slug is an inherited property name', async () => {
		const { entries, server, browser } = await loadCollection('named', inherited);

		for (const slug of inherited) {
			expect(entries.getEntry(slug).slug).toBe(slug);
			await expect(server.loadComponent(slug)).resolves.toBeTypeOf('function');
			const component = (await browser.loadComponent(slug)) as unknown as () => string;
			expect(component()).toBe(slug);
		}
	});

	const awkward = ["it's-new", 'back\\slash', 'line\nbreak', '</script>', '`${x}`"'];

	test.each(awkward)('finds the entry whose slug is %j', async (slug) => {
		const { entries, server, browser } = await loadCollection('awkward', awkward);

		expect(entries.getEntry(slug).slug).toBe(slug);
		await expect(server.loadComponent(slug)).resolves.toBeTypeOf('function');
		const component = (await browser.loadComponent(slug)) as unknown as () => string;
		expect(component()).toBe(slug);
	});
});
