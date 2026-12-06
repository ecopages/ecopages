import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { originalPositionFor, TraceMap, type SourceMapInput } from '@jridgewell/trace-mapping';
import {
	attributeComponentIdentity,
	attributeMdxComponentIdentity,
	createEcoComponentMetaPlugin,
	readExportedComponentIdentities,
} from './eco-component-meta-plugin';
import { getPluginTransform } from '../__fixtures__/build/transform-plugin';
import type { EcoPagesAppConfig } from '../config/internal-types';
import { SourceKeys } from '../utils/source-key.ts';
import { createPartialAppConfig, createPartialAppRuntime } from '../__fixtures__/runtime/source-keys-runtime.ts';

/**
 * Creates a regex pattern to match identity attribution with any id hash.
 * The id is a base36 hash that varies, so we match it with a pattern. `file` is absolute; the attribution names it
 * relative to the `/path/to` app root of these tests.
 */
function ecoMetaPattern(file: string, integration: string): RegExp {
	const escapedFile = path.relative('/path/to', file).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	return new RegExp(
		`bindComponentIdentity\\(\\{ id: "[a-z0-9]+", file: "${escapedFile}", integration: "${integration}"(?:, defaultPage: true)? \\},`,
	);
}

describe('eco-component-meta-plugin', () => {
	const Config = {
		rootDir: '/path/to',
		appRuntime: { sourceKeys: new SourceKeys('/path/to') },
		integrations: [
			{
				name: 'kitajs',
				extensions: ['.kita.tsx'],
				jsxImportSource: '@kitajs/html',
			},
			{
				name: 'react',
				extensions: ['.tsx'],
				jsxImportSource: 'react',
			},
			{
				name: 'test-string',
				extensions: ['.ts'],
			},
		],
	} as EcoPagesAppConfig;

	const plugin = createEcoComponentMetaPlugin({ config: Config, environment: 'server' });
	const transform = getPluginTransform(plugin);

	async function runPluginOnContent(content: string, filePath: string) {
		let regexFilter: RegExp | undefined;
		let transformCallback: ((code: string, id: string) => unknown) | undefined;

		const buildMock = {
			transform: (options: { filter: RegExp }, callback: (code: string, id: string) => unknown) => {
				regexFilter = options.filter;
				transformCallback = callback;
			},
			onEnd: () => undefined,
		};

		plugin.setup(buildMock as never);

		if (!transformCallback || !regexFilter) {
			throw new Error('Plugin did not register transform handler');
		}

		if (!regexFilter.test(filePath)) {
			throw new Error(`File path ${filePath} does not match plugin filter ${regexFilter}`);
		}

		const transformed = await transformCallback(content, filePath);
		const code =
			typeof transformed === 'string'
				? transformed
				: transformed && typeof transformed === 'object' && 'code' in transformed
					? String(transformed.code)
					: content;
		return { contents: code };
	}

	it('creates a shared transform primitive that can run without the loader wrapper', () => {
		const result = transform.transform(
			"import { eco } from '@ecopages/core';\nexport default eco.page({ render: () => '<main />' });",
			'/path/to/pages/index.tsx',
		);

		expect(typeof result).toBe('object');
		expect((result as { code: string }).code).toMatch(ecoMetaPattern('/path/to/pages/index.tsx', 'react'));
	});

	it('marks the identity of the call the module default-exports, directly or through a const, and no other', () => {
		const direct = transform.transform(
			"import { eco } from '@ecopages/core';\nexport default eco.page({ render: () => '<main />' });",
			'/path/to/pages/direct.tsx',
		) as { code: string };
		const throughConst = transform.transform(
			"import { eco } from '@ecopages/core';\nconst View = eco.page({ render: () => '<main />' });\nexport default View;",
			'/path/to/pages/const.tsx',
		) as { code: string };
		const wrapped = transform.transform(
			"import { eco } from '@ecopages/core';\nconst make = () => eco.page({ render: () => '<main />' });\nexport default make();",
			'/path/to/pages/wrapped.tsx',
		) as { code: string };

		expect(direct.code).toContain('integration: "react", defaultPage: true }');
		expect(throughConst.code).toContain('integration: "react", defaultPage: true }');
		expect(wrapped.code).not.toContain('defaultPage');
	});

	it('marks no identity when the module default-exports a Component rather than a Page', () => {
		const component = transform.transform(
			"import { eco } from '@ecopages/core';\nexport default eco.component({ render: () => '<main />' });",
			'/path/to/pages/component.tsx',
		) as { code: string };

		expect(component.code).toContain('bindComponentIdentity(');
		expect(component.code).not.toContain('defaultPage');
	});

	it('filters on every dot of an extension', () => {
		expect(transform.filter.test('/src/a.kita.tsx')).toBe(true);
		expect(transform.filter.test('/src/a.kitaXtsx')).toBe(false);
	});

	it('filters every script module, not only the extensions an Integration owns', () => {
		const { filter } = getPluginTransform(
			createEcoComponentMetaPlugin({
				environment: 'server',
				config: createPartialAppConfig('/src', { integrations: [{ name: 'mdx', extensions: ['.mdx'] }] }),
			}),
		);

		expect(filter.test('/src/index.ts')).toBe(true);
		expect(filter.test('/src/page.mdx')).toBe(false);
	});

	it('leaves an unreached module outside the app root that no Integration owns untouched', () => {
		const code = `import './style.css';\nexport const Card = () => '';`;
		expect(transform.transform(code, '/elsewhere/kit/card.js')).toEqual({ code });
	});

	it('names a component of a linked package outside the app root by its package, which the process then resolves', () => {
		const workspace = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-meta-package-'))));
		onTestFinished(() => rmSync(workspace, { recursive: true, force: true }));
		const rootDir = path.join(workspace, 'apps', 'site');
		const packageDir = path.join(workspace, 'packages', 'ui');
		mkdirSync(rootDir, { recursive: true });
		mkdirSync(path.join(packageDir, 'src'), { recursive: true });
		writeFileSync(path.join(packageDir, 'package.json'), JSON.stringify({ name: '@acme/ui', version: '1.0.0' }));
		const file = path.join(packageDir, 'src', 'card.tsx');
		writeFileSync(file, '');
		const sourceKeys = new SourceKeys(rootDir);
		const { transform: transformIn } = getPluginTransform(
			createEcoComponentMetaPlugin({
				config: { ...Config, rootDir, appRuntime: createPartialAppRuntime(rootDir, { sourceKeys }) },
				environment: 'server',
			}),
		);

		const result = transformIn(
			"import { eco } from '@ecopages/core';\nexport const Card = eco.component({ render: () => '<div />' });",
			file,
		);

		expect((result as { code: string }).code).toContain('file: "package:@acme/ui@1.0.0/src/card.tsx"');
		expect(sourceKeys.resolve('package:@acme/ui@1.0.0/src/card.tsx')).toBe(file);
	});

	it('leaves a module under node_modules that no Integration owns untouched', () => {
		const code = `import './style.css';\nexport const Card = () => '';`;
		expect(transform.transform(code, '/path/to/node_modules/kit/card.js')).toEqual({ code });
	});

	it('attributes a Page of a package installed in node_modules by its package, as one of a linked package', () => {
		const rootDir = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-meta-installed-'))));
		onTestFinished(() => rmSync(rootDir, { recursive: true, force: true }));
		const packageDir = path.join(rootDir, 'node_modules', '@acme', 'shop');
		mkdirSync(packageDir, { recursive: true });
		writeFileSync(path.join(packageDir, 'package.json'), JSON.stringify({ name: '@acme/shop', version: '2.0.0' }));
		const file = path.join(packageDir, 'cart.kita.tsx');
		writeFileSync(file, '');
		const { transform: transformIn } = getPluginTransform(
			createEcoComponentMetaPlugin({
				config: { ...Config, rootDir, appRuntime: createPartialAppRuntime(rootDir) },
				environment: 'server',
			}),
		);

		const result = transformIn(
			"import { eco } from '@ecopages/core';\nexport default eco.page({ render: () => '<main />' });",
			file,
		);

		const code = (result as { code: string }).code;
		expect(code).toContain('file: "package:@acme/shop@2.0.0/cart.kita.tsx", integration: "kitajs"');
		expect(code).toContain('@jsxImportSource @kitajs/html');
	});

	it('attributes the file an id with a query suffix names', () => {
		const result = transform.transform(
			"import { eco } from '@ecopages/core';\nexport default eco.page({ render: () => '<main />' });",
			'/path/to/pages/index.tsx?import',
		);

		expect((result as { code: string }).code).toMatch(ecoMetaPattern('/path/to/pages/index.tsx', 'react'));
	});

	it('maps attributed component code back to its source lines', () => {
		const filePath = '/path/to/pages/index.tsx';
		const source = [
			"import { eco } from '@ecopages/core';",
			'',
			'export default eco.page({',
			"\trender: () => '<main />',",
			'});',
		].join('\n');
		const result = transform.transform(source, filePath) as { code: string; map?: SourceMapInput };

		expect(result.map).toBeDefined();
		const mappedLine = result.code.split('\n').findIndex((line) => line.includes('render:'));
		expect(mappedLine).toBeGreaterThanOrEqual(0);

		const original = originalPositionFor(new TraceMap(result.map as SourceMapInput), {
			line: mappedLine + 1,
			column: result.code.split('\n')[mappedLine]!.indexOf('render:'),
		});

		expect(original).toMatchObject({ line: 4, source: expect.stringContaining('index.tsx') });
	});

	it('composes MDX identity edits with the compiler source map', () => {
		const filePath = '/path/to/pages/post.mdx';
		const compiled = [
			'// generated header',
			'// generated header',
			'export const config = { components: {} }; export default function MDXContent() { return <h1>Hello</h1>; }',
		].join('\n');
		const result = attributeMdxComponentIdentity(compiled, filePath, 'mdx', '/path/to', {
			version: 3,
			sources: [filePath],
			sourcesContent: ['# Hello\n\nWorld\n\nBody'],
			names: [],
			mappings: ';;AAAA',
		});
		const mappedColumn = result.code.indexOf('MDXContent');
		const codeBeforePosition = result.code.slice(0, mappedColumn);
		const original = originalPositionFor(new TraceMap(result.map as SourceMapInput), {
			line: codeBeforePosition.split('\n').length,
			column: mappedColumn - codeBeforePosition.lastIndexOf('\n') - 1,
		});

		expect(original).toMatchObject({ line: 1, source: expect.stringContaining('post.mdx') });
	});

	it('keeps the identity map when the MDX compiler map is empty', () => {
		const filePath = '/path/to/pages/post.mdx';
		const compiled = 'export const config = {}; export default function MDXContent() { return null; }';
		const result = attributeMdxComponentIdentity(compiled, filePath, 'mdx', '/path/to', { mappings: '' });

		expect(result.map).toBeDefined();
	});

	it('does not attribute direct component config assignments', async () => {
		const content = `
			const MyComponent = eco.component({ render: () => null });
            MyComponent.config = {
                dependencies: {}
            };
        `;

		const result = await runPluginOnContent(content, '/path/to/component.tsx');

		expect(result).toBeDefined();
		expect(result.contents).toMatch(ecoMetaPattern('/path/to/component.tsx', 'react'));
		expect(result.contents).toContain('MyComponent.config = {\n                dependencies: {}');
	});

	it('does not bind identity into config patterns in non-EcoComponent files', async () => {
		const content = `
            export const config = {
                apiUrl: 'https://api.example.com',
                theme: 'dark'
            };
        `;

		const result = await runPluginOnContent(content, '/path/to/settings.tsx');

		expect(result).toBeDefined();
		expect(result.contents).not.toContain('bindComponentIdentity');
	});

	it('does not attribute manually shaped components', async () => {
		const content = `
            import type { EcoComponent } from '@ecopages/core';

            export const LitCounter: EcoComponent = {
                config: {
                    dependencies: {
                        scripts: ['lit-counter.script.ts'] } } };
        `;

		const result = await runPluginOnContent(content, '/path/to/lit-counter.ts');

		expect(result).toBeDefined();
		expect(result.contents).not.toContain('bindComponentIdentity');
	});

	it('does not inject identity into embedded source strings', async () => {
		const content = `
            const source = "export const Widget = eco.component({ render: () => null });";
            export const Page = eco.page({ render: () => source });
        `;

		const result = await runPluginOnContent(content, '/path/to/page.tsx');

		expect(result.contents).toContain(
			'const source = "export const Widget = eco.component({ render: () => null });";',
		);
		expect(result.contents.match(/bindComponentIdentity/g)).toHaveLength(2);
	});

	it('binds identity into eco.component() call', async () => {
		const content = `
            import { eco } from '@ecopages/core';
            export const Counter = eco.component${'<CounterProps>'}({
                dependencies: {
                    scripts: ['./counter.ts'] },
                render: () => '${'<div>'}Counter${'</div>'}' });
        `;

		const result = await runPluginOnContent(content, '/path/to/counter.tsx');

		expect(result).toBeDefined();
		expect(result.contents).toMatch(ecoMetaPattern('/path/to/counter.tsx', 'react'));
		expect(result.contents).toContain('eco.component' + '<CounterProps>(bindComponentIdentity(');
	});

	it('leaves the ecopages virtual imports of the declaring module out of its discovery', async () => {
		const content = `
            import { eco } from '@ecopages/core';
            import { hero } from 'ecopages:images';
            export default eco.page({ render: () => hero.src });
        `;

		const result = await runPluginOnContent(content, '/path/to/gallery.tsx');

		expect(result.contents).not.toContain('virtualImports');
	});

	it('binds identity into eco.page call', async () => {
		const content = `
            import { eco } from '@ecopages/core';
            export default eco.page({
                dependencies: {
                    components: [] },
                render: () => '${'<main>'}Page${'</main>'}' });
        `;

		const result = await runPluginOnContent(content, '/path/to/pages/index.tsx');

		expect(result).toBeDefined();
		expect(result.contents).toMatch(ecoMetaPattern('/path/to/pages/index.tsx', 'react'));
	});

	it('binds identity into eco.layout call', async () => {
		const content = `
            import { eco } from '@ecopages/core';
            export const MainLayout = eco.layout({
                render: ({ children }) => '${'<main>'}' + children + '${'</main>'}' });
        `;

		const result = await runPluginOnContent(content, '/path/to/layouts/main-layout.tsx');

		expect(result).toBeDefined();
		expect(result.contents).toMatch(ecoMetaPattern('/path/to/layouts/main-layout.tsx', 'react'));
	});

	it('binds identity into eco.html call', async () => {
		const content = `
            import { eco } from '@ecopages/core';
            export default eco.html({
                render: ({ children }) => '${'<html><body>'}' + children + '${'</body></html>'}' });
        `;

		const result = await runPluginOnContent(content, '/path/to/html.tsx');

		expect(result).toBeDefined();
		expect(result.contents).toMatch(ecoMetaPattern('/path/to/html.tsx', 'react'));
	});

	it('binds identity into eco.component() with lazy dependencies', async () => {
		const content = `
            export const LazyCounter = eco.component({
                dependencies: {
					scripts: [{ src: './counter.ts', lazy: { 'on:interaction': 'click' } }] },
                render: () => '${'<div>'}Lazy${'</div>'}' });
        `;

		const result = await runPluginOnContent(content, '/path/to/lazy-counter.tsx');

		expect(result).toBeDefined();
		expect(result.contents).toMatch(ecoMetaPattern('/path/to/lazy-counter.tsx', 'react'));
	});

	it('should detect kitajs integration from .kita.tsx extension', async () => {
		const content = `import { eco } from '@ecopages/core';
import type { PageHeadProps } from '@ecopages/core';

export const Head = eco.component<PageHeadProps<string>>({
	dependencies: {
		stylesheets: ['../styles/global.css'] },
	render: ({ metadata, children }) => (
		<head>
			<meta charset="UTF-8" />
			{children}
		</head>
	) });`;

		const result = await runPluginOnContent(content, '/path/to/includes/head.kita.tsx');

		expect(result).toBeDefined();
		expect(result.contents).toMatch(ecoMetaPattern('/path/to/includes/head.kita.tsx', 'kitajs'));
		expect(result.contents.startsWith('/** @jsxImportSource @kitajs/html */\n')).toBe(true);
	});

	it('should not duplicate an existing jsx import source pragma', async () => {
		const content = `/** @jsxImportSource @kitajs/html */
import { eco } from '@ecopages/core';

export const Head = eco.component({ render: () => <head /> });`;

		const result = await runPluginOnContent(content, '/path/to/includes/head.kita.tsx');

		expect(result).toBeDefined();
		expect(result.contents.match(/@jsxImportSource @kitajs\/html/g)).toHaveLength(1);
	});

	it('should handle eco.page with complex generic types', async () => {
		const content = `
import { eco } from '@ecopages/core';

export default eco.page<{ title: string; callback: (arg: string) => void }>({
	props: async () => ({ title: 'Hello', callback: () => {} }),
	render: (props) => '<div>' + props.title + '</div>' });
`;

		const result = await runPluginOnContent(content, '/path/to/pages/complex.tsx');

		expect(result).toBeDefined();
		expect(result.contents).toMatch(ecoMetaPattern('/path/to/pages/complex.tsx', 'react'));
	});

	it('should handle multiple eco.component calls in same file', async () => {
		const content = `
import { eco } from '@ecopages/core';

export const Button = eco.component({
	render: () => '<button>Click</button>' });

export const Input = eco.component({
	render: () => '<input type="text" />' });
`;

		const result = await runPluginOnContent(content, '/path/to/components.tsx');

		expect(result).toBeDefined();
		const matches = result.contents.match(
			/bindComponentIdentity\(\{ id: "[a-z0-9]+", file: "components\.tsx", integration: "react" \},/g,
		);
		expect(matches).toHaveLength(2);
	});

	describe('declaration identity', () => {
		const filePath = '/path/to/layouts.tsx';
		const idsOf = (code: string): string[] =>
			[...code.matchAll(/bindComponentIdentity\(\{ id: "([a-z0-9]+)"/g)].map((match) => match[1]!);
		const attribute = (source: string): string[] =>
			idsOf(attributeComponentIdentity(source, filePath, { integration: 'react', projectRoot: '/path/to' }).code);

		it('gives each declaration in one file its own id', () => {
			const ids = attribute(`
import { eco } from '@ecopages/core';
export const BaseLayout = eco.layout({ render: () => '<main />' });
export const DocsLayout = eco.layout({ render: () => '<article />' });
`);

			expect(ids).toHaveLength(2);
			expect(ids[0]).not.toBe(ids[1]);
		});

		it('keeps named ids stable when declarations are added or reordered', () => {
			const [base, docs] = attribute(`
import { eco } from '@ecopages/core';
export const BaseLayout = eco.layout({ render: () => '<main />' });
export const DocsLayout = eco.layout({ render: () => '<article />' });
`);
			const [, docsAfter, baseAfter] = attribute(`
import { eco } from '@ecopages/core';
const helper = 1;
export const Extra = eco.component({ render: () => '<span />' });
export const DocsLayout = eco.layout({ render: () => '<article>edited</article>' });
export const BaseLayout = eco.layout({ render: () => '<main />' });
`);

			expect(docsAfter).toBe(docs);
			expect(baseAfter).toBe(base);
		});

		it('gives a default export and unbound calls distinct ids', () => {
			const ids = attribute(`
import { eco } from '@ecopages/core';
export default eco.page({ render: () => '<main />' });
register(eco.component({ render: () => '<a />' }));
register(eco.component({ render: () => '<b />' }));
`);

			expect(new Set(ids).size).toBe(3);
		});
	});

	describe('readExportedComponentIdentities', () => {
		const filePath = '/path/to/components.tsx';
		const read = (source: string) =>
			readExportedComponentIdentities(source, filePath, { integration: 'ecopages-jsx', projectRoot: '/path/to' });
		const attributedIds = (source: string): string[] =>
			[
				...attributeComponentIdentity(source, filePath, {
					integration: 'ecopages-jsx',
					projectRoot: '/path/to',
				}).code.matchAll(/bindComponentIdentity\(\{ id: "([a-z0-9]+)"/g),
			].map((match) => match[1]!);

		it('reads the ids the attribution binds for each form of exported call', () => {
			const source = `
import { eco } from '@ecopages/core';
const helper = () => eco.component({ render: () => '<i />' });
export const Card = eco.component({ render: () => '<article />' });
const Local = eco.component({ render: () => '<b />' }) satisfies object;
export { Local as Aliased };
export default eco.component({ render: () => '<main />' });
`;
			const [helperId, cardId, localId, defaultId] = attributedIds(source);
			const identities = read(source);

			expect(identities.get('Card')).toEqual({ id: cardId, file: 'components.tsx', integration: 'ecopages-jsx' });
			expect(identities.get('Aliased')?.id).toBe(localId);
			expect(identities.get('default')?.id).toBe(defaultId);
			expect([...identities.values()].map((identity) => identity.id)).not.toContain(helperId);
			expect(identities.has('helper')).toBe(false);
		});

		it('has no entry for an export whose value is not the call itself', () => {
			const identities = read(`
import { eco } from '@ecopages/core';
export const make = () => eco.component({ render: () => '<i />' });
export const wrapped = wrap(eco.component({ render: () => '<b />' }));
export let mutable = eco.component({ render: () => '<u />' });
export const Owned = eco.component({ integration: 'react', render: () => '<s />' });
export const Spread = eco.component({ ...base, render: () => '<q />' });
const options = { render: () => '<p />' };
export const Indirect = eco.component(options);
`);

			expect([...identities.keys()]).toEqual([]);
		});
	});

	it('should handle eco.component with empty config object', async () => {
		const content = `
import { eco } from '@ecopages/core';

export const Simple = eco.component({});
`;

		const result = await runPluginOnContent(content, '/path/to/simple.tsx');

		expect(result).toBeDefined();
		expect(result.contents).toMatch(ecoMetaPattern('/path/to/simple.tsx', 'react'));
	});

	it('does not bind identity twice when the factory argument is already bound', async () => {
		const content = `
import { bindComponentIdentity, eco } from '@ecopages/core';

export const Simple = eco.component(bindComponentIdentity(
	{ id: 'simple', file: '/path/to/simple.tsx', integration: 'react' },
	{},
));
`;

		const result = await runPluginOnContent(content, '/path/to/simple.tsx');

		expect(result.contents.match(/bindComponentIdentity/g)).toHaveLength(2);
	});

	it('leaves text mentions of Eco factories unchanged', () => {
		const content = `// eco.page({ render: () => null });\nconst example = 'eco.component({ render: () => null })';`;

		expect(
			attributeComponentIdentity(content, '/path/to/example.ts', {
				integration: 'test-string',
				projectRoot: '/path/to',
			}).code,
		).toBe(content);
	});

	it('should not inject into non-eco call expressions', async () => {
		const content = `
import { other } from 'some-lib';

export const Thing = other.component({
	render: () => '<div>Thing</div>' });
`;

		const result = await runPluginOnContent(content, '/path/to/thing.tsx');

		expect(result).toBeDefined();
		expect(result.contents).not.toContain('bindComponentIdentity');
	});

	it('should not inject into non-config variable declarations', async () => {
		const content = `
const settings = {
	theme: 'dark',
	locale: 'en' };
`;

		const result = await runPluginOnContent(content, '/path/to/settings.ts');

		expect(result).toBeDefined();
		expect(result.contents).not.toContain('bindComponentIdentity');
	});

	it('should handle file paths with special characters in directory', async () => {
		const content = `
import { eco } from '@ecopages/core';

export default eco.page({
	render: () => '<div>Page</div>' });
`;

		const result = await runPluginOnContent(content, '/path/to/my-app/pages/index.tsx');

		expect(result).toBeDefined();
		expect(result.contents).toMatch(ecoMetaPattern('/path/to/my-app/pages/index.tsx', 'react'));
	});

	it('should handle eco.component with nested object in dependencies', async () => {
		const content = `
import { eco } from '@ecopages/core';

export const LazyComponent = eco.component({
	dependencies: {
		stylesheets: ['./style.css'],
		scripts: [{ src: './script.ts', lazy: { 'on:interaction': 'click' } }],
		components: [] },
	render: () => '<div>Lazy</div>' });
`;

		const result = await runPluginOnContent(content, '/path/to/lazy.tsx');

		expect(result).toBeDefined();
		expect(result.contents).toMatch(ecoMetaPattern('/path/to/lazy.tsx', 'react'));
	});

	it('should preserve original code structure after injection', async () => {
		const content = `import { eco } from '@ecopages/core';

export const Counter = eco.component({
	dependencies: {
		scripts: ['./counter.ts'] },
	render: () => '<button>0</button>' });`;

		const result = await runPluginOnContent(content, '/path/to/counter.tsx');

		expect(result).toBeDefined();
		expect(result.contents).toContain("import { eco, bindComponentIdentity } from '@ecopages/core';");
		expect(result.contents).toContain("scripts: ['./counter.ts']");
		expect(result.contents).toContain("render: () => '<button>0</button>'");
	});

	it('should handle query string in file path for cache busting', async () => {
		const content = `
import { eco } from '@ecopages/core';

export default eco.page({
	render: () => '<div>Page</div>' });
`;

		const result = await runPluginOnContent(content, '/path/to/pages/index.tsx?update=123456');

		expect(result).toBeDefined();
		expect(result.contents).toMatch(ecoMetaPattern('/path/to/pages/index.tsx', 'react'));
	});

	it('does not attribute files that no Integration owns', () => {
		const result = transform.transform(
			"import { eco } from '@ecopages/core';\nexport default eco.page({ render: () => '<main />' });",
			'/path/to/notes.md',
		);

		expect(typeof result).toBe('object');
		expect((result as { code: string }).code).not.toContain('bindComponentIdentity');
		expect((result as { code: string }).code).not.toContain('unknown');
	});

	describe('Regression: eco-blog views failure', () => {
		it('binds identity into a kitajs page with complex props', async () => {
			const content = `import { eco } from '@ecopages/core';
import { MainLayout } from '@/layouts/main-layout.kita';
import type { Post } from '@/lib/db';

export interface BlogListProps {
	posts: Post[];
}

export const BlogList = eco.page<BlogListProps>({
	layout: MainLayout,
	metadata: () => ({
		title: 'EcoBlog | Home',
		description: 'A blog about sustainability and technology' }),
	render: ({ posts }) => {
		return (
			<div class="max-w-3xl mx-auto space-y-12">
                {/* content */}
			</div>
		);
	} });`;

			const result = await runPluginOnContent(
				content,
				'/path/to/playground/eco-blog/src/views/blog-list.kita.tsx',
			);

			expect(result).toBeDefined();
			expect(result.contents).toMatch(
				ecoMetaPattern('/path/to/playground/eco-blog/src/views/blog-list.kita.tsx', 'kitajs'),
			);
		});

		it('binds identity when the eco call is not at the top level', async () => {
			const content = `
                import { eco } from '@ecopages/core';
                const createPage = () => eco.page({ render: () => 'hi' });
                export default createPage();
            `;
			const result = await runPluginOnContent(content, '/path/to/nested.tsx');
			expect(result.contents).toMatch(ecoMetaPattern('/path/to/nested.tsx', 'react'));
		});
	});
});
