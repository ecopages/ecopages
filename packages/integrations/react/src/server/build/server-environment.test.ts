import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import type { EcoBuildPlugin } from '@ecopages/core/integration/build';
import { createStringMarkupIntegration } from '@ecopages/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFixtureUserConfig } from '../../../../../core/__fixtures__/app/fixture-user-config.ts';
import { emitProductionServerModules } from '../../../../../core/src/build/cache/pages-unified-graph-build.ts';
import { attachDevServerGraph } from '../../../../../core/src/build/server/dev-server-graph.test-helpers.ts';
import { finalizeEcoPagesConfig } from '../../../../../core/src/config/assembly/finalize-config.ts';
import { requireAppRuntime } from '../../../../../core/src/utils/app-runtime.ts';
import { mdxDocuments } from './documents.test-helpers.ts';
import { createServerEnvironmentPlugin } from './server-environment.ts';

const PACKAGES = path.resolve(path.dirname(path.fromFileUrl(import.meta.url)), '../../../node_modules');

const SOURCES = {
	'package.json': JSON.stringify({
		type: 'module',
		dependencies: {
			'@ecopages/react': '*',
			'@ecopages/core': '*',
			react: '*',
			'react-dom': '*',
			driver: '*',
			kit: '*',
			legacy: '*',
			isolated: '*',
		},
	}),
	'node_modules/driver/package.json': JSON.stringify({
		name: 'driver',
		version: '1.0.0',
		type: 'module',
		exports: './index.js',
	}),
	'node_modules/driver/index.js': `export const connections = [];\nexport const connect = () => { const pool = { id: connections.length }; connections.push(pool); return pool; };\n`,
	'node_modules/kit/package.json': JSON.stringify({
		name: 'kit',
		version: '1.0.0',
		type: 'module',
		exports: { '.': './index.js', './build': { 'react-server': './server.js', default: './client.js' } },
	}),
	'node_modules/kit/index.js': `export { Dialog } from './dialog.js';\n`,
	'node_modules/kit/dialog.js': `'use client';\nimport { createContext, useState } from 'react';\nexport const DialogContext = createContext('none');\nexport function Dialog() { return useState('dialog')[0]; }\n`,
	'node_modules/kit/server.js': `export const build = 'server';\n`,
	'node_modules/kit/client.js': `export const build = 'client';\nexport const pageOnly = true;\n`,
	'node_modules/dual/package.json': JSON.stringify({
		name: 'dual',
		version: '1.0.0',
		exports: {
			'react-server': { browser: './ordinary.cjs', import: './import.mjs', node: { require: './require.cjs' } },
			default: './ordinary.cjs',
		},
	}),
	'node_modules/dual/import.mjs': `export const kind = 'import';\n`,
	'node_modules/dual/require.cjs': `exports.kind = 'require';\n`,
	'node_modules/dual/ordinary.cjs': `exports.kind = 'ordinary';\n`,
	'node_modules/legacy/package.json': JSON.stringify({ name: 'legacy', version: '1.0.0', main: './index.cjs' }),
	'node_modules/legacy/index.cjs': `exports.kind = require('dual').kind;\n`,
	'node_modules/.store/isolated/package.json': JSON.stringify({
		name: 'isolated',
		version: '1.0.0',
		main: './index.js',
	}),
	'node_modules/.store/isolated/index.js': `'use client';\nconst Isolated = () => null;\nIsolated.Panel = () => null;\nmodule.exports = Isolated;\n`,
	'src/stars.ts': `'use client';\nexport * from './button';\nexport * from './more-stars';\nexport * from 'kit/build';\nexport * from 'legacy';\n`,
	'src/more-stars.ts': `'use client';\nexport * from './stars';\nexport * from './plain';\nexport const More = () => null;\n`,
	'src/registry.ts': `export const load = () => import('./hero');\n`,
	'src/hero.tsx': `import * as React from 'react';\nimport { Button } from './button';\nexport { Button, React };\n`,
	'src/plain.tsx': `'use client';
export type PlainProps = { onPress: () => void };
export default function Plain({ onPress }: PlainProps) { return <i onClick={onPress} />; }
`,
	'src/forms.tsx': `'use client';
interface Props { a: string }
type Options = { b: string };
export { Above, Props, type Options };
export const { Root, items: [Item] } = { Root: () => null, items: [() => null] };
const Above = () => null;
function Form(props: Props): null;
function Form() { return null; }
export default Form;
`,
	'src/lazy.tsx': `import { version } from 'react';\nimport { pool } from './db';\nexport { pool, version };\n`,
	'src/db.ts': `import type { ReactNode } from 'react';\nimport { ReactElement, ReactPortal } from 'react';\nexport type Row = ReactNode | ReactElement;\nexport type { ReactPortal };\nexport { type ReactChild } from 'react';\nimport { connect, connections } from 'driver';\nexport const pool: { id: number } = connect();\nexport { connections };\n`,
	'src/service.ts': `import { cache } from 'react';\nclass Service { constructor(readonly read = cache(() => ({}))) {} }\nexport const service = new Service();\n`,
	'src/queries.ts': `import { cache } from 'react';\nimport { pool } from './db';\nexport const reads: number[] = [];\nexport const readUser = cache(async (id: number) => { reads.push(id); return \`user \${id} of pool \${pool.id}\`; });\n`,
	'src/button.tsx': `'use client';\nimport { createContext, useState } from 'react';\nexport const Theme = createContext('light');\nexport function Button({ label }: { label: string }) { return <button>{useState(label)[0]}</button>; }\n`,
	'src/feed.tsx': `import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { renderToPipeableStream } from 'react-server-dom-parcel/server.node';
import { Dialog } from 'kit';
import { build } from 'kit/build';
import { Button, Theme } from './button';
import { connections, pool } from './db';
import { kind } from 'legacy';
import * as plain from './plain';
import * as forms from './forms';
import Isolated, { Panel as IsolatedPanel } from 'isolated';
import * as isolated from 'isolated';
import { service } from './service';
import * as stars from './stars';
import { load } from './registry';
import { readUser, reads } from './queries';
import { mailer } from './mailer';
export const lazy = () => import('./lazy');
async function Name() { return <b>{await readUser(1)}</b>; }
function Feed() { return <Theme value="dark"><Name /><Name /><Name /><Button label="Save" /><Dialog /><Isolated /><isolated.Panel /><Cached /><Cached /></Theme>; }
const services = new Set<object>();
function Cached() { services.add(service.read()); return null; }
export const loadIsolated = () => import('isolated').then((module) => module.default);
export const flight = () => renderToPipeableStream(<Feed />);
const Mail = ({ name }: { name: string }) => <p>Hello {name}</p>;
export const mail = async () => (await import('react-dom/server')).renderToStaticMarkup(<Mail name="Ada" />);
export const mailWithClient = () => renderToStaticMarkup(<Button label="Save" />);
export { Button, build, connections, forms, IsolatedPanel, kind, load, mailer, plain, pool, React, reads, services, stars };
`,
	'src/mailer.tsx': `import { renderToStaticMarkup } from 'react-dom/server';
export const mailer = { send: () => renderToStaticMarkup(<p>sent</p>) };
`,
	'src/pages/index.ts': `import * as React from 'react';
import { mailer } from '../mailer';
import { build } from 'kit/build';
import { Button } from '../button';
import { connections, pool } from '../db';
import * as feed from '../feed.tsx?react-server';
export const label = 'first';
export { Button, build, connections, feed, mailer, pool, React };
`,
};

type Pool = { id: number };
type Graph = {
	label: string;
	Button: unknown;
	build: string;
	connections: Pool[];
	mailer: { send(): string };
	pool: Pool;
	React: Record<string, unknown>;
	feed: Omit<Graph, 'feed'> & {
		reads: number[];
		kind: string;
		plain: Record<string, { $$typeof: symbol }>;
		forms: Record<string, unknown>;
		stars: Record<string, unknown>;
		IsolatedPanel: unknown;
		services: Set<object>;
		loadIsolated(): Promise<unknown>;
		lazy(): Promise<{ pool: Pool }>;
		load(): Promise<{ Button: unknown; React: Record<string, unknown> }>;
		mail(): Promise<string>;
		mailWithClient(): string;
		flight(): { pipe(destination: NodeJS.WritableStream): void };
	};
};

const isReference = (value: unknown): boolean =>
	(value as { $$typeof?: symbol }).$$typeof === Symbol.for('react.client.reference');

async function readFlight(graph: Graph): Promise<string> {
	const { PassThrough } = await import('node:stream');
	const output = new PassThrough();
	graph.feed.flight().pipe(output);
	return (await output.toArray()).join('');
}

describe('server environment', () => {
	let appDir: string;
	const write = (file: string, source: string) => {
		mkdirSync(path.dirname(path.join(appDir, file)), { recursive: true });
		writeFileSync(path.join(appDir, file), source);
	};
	const link = (name: string) => {
		mkdirSync(path.dirname(path.join(appDir, 'node_modules', name)), { recursive: true });
		symlinkSync(realpathSync(path.join(PACKAGES, name)), path.join(appDir, 'node_modules', name), 'dir');
	};
	const createConfig = (globalScriptResolution?: 'browser-build') => {
		const integration = createStringMarkupIntegration({ extensions: ['.ts'] });
		let plugin: EcoBuildPlugin | undefined;
		const content: EcoBuildPlugin = {
			name: 'content',
			setup: (build) =>
				build.onResolve({ filter: /^content:button$/ }, () => ({ path: path.join(appDir, 'src/button.tsx') })),
		};
		integration.plugins = (app) => [content, (plugin ??= createServerEnvironmentPlugin(app, mdxDocuments))];
		return finalizeEcoPagesConfig(createFixtureUserConfig({ rootDir: appDir, integrations: [integration] }), {
			globalScriptResolution,
		});
	};
	const expectOneApp = async (graph: Graph) => {
		expect(graph.feed.pool).toBe(graph.pool);
		expect(graph.feed.mailer).toBe(graph.mailer);
		expect(graph.feed.mailer.send()).toBe('<p>sent</p>');
		expect(graph.connections).toEqual([{ id: 0 }]);
		expect(graph.feed.connections).toBe(graph.connections);
		expect(graph.React.useState).toBeTypeOf('function');
		expect(graph.feed.React.useState).toBeUndefined();
		expect([graph.build, graph.feed.build]).toEqual(['client', 'server']);
		expect(isReference(graph.feed.Button)).toBe(true);
		expect(isReference(graph.Button)).toBe(false);
		expect(() => (graph.feed.Button as () => void)()).toThrow('Button of');
		expect(graph.feed.kind).toBe('require');
		expect(Object.keys(graph.feed.plain)).toEqual(['default']);
		expect(isReference(graph.feed.plain.default)).toBe(true);
		expect(Object.keys(graph.feed.forms).sort()).toEqual(['Above', 'Item', 'Root', 'default']);
		expect(Object.values(graph.feed.forms).every(isReference)).toBe(true);
		expect(Object.keys(graph.feed.stars).sort()).toEqual(['Button', 'More', 'Theme', 'build', 'kind', 'pageOnly']);
		expect(isReference(graph.feed.stars.Theme)).toBe(true);
		expect(isReference(graph.feed.IsolatedPanel)).toBe(true);
		expect(isReference(await graph.feed.loadIsolated())).toBe(true);
		const hero = await graph.feed.load();
		expect(isReference(hero.Button)).toBe(true);
		expect(hero.React.useState).toBeUndefined();
		expect((await graph.feed.lazy()).pool).toBe(graph.pool);
		expect(await graph.feed.mail()).toBe('<p>Hello Ada</p>');
		expect(() => graph.feed.mailWithClient()).toThrow('is a client component');
		const flight = await readFlight(graph);
		expect(flight.match(/user 1 of pool 0/g)).toHaveLength(3);
		expect(graph.feed.reads).toEqual([1]);
		expect(graph.feed.services.size).toBe(1);
		for (const name of ['Button', 'Theme', 'Dialog', 'default', 'Panel']) expect(flight).toContain(`"${name}"`);
	};

	beforeEach(() => {
		appDir = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-server-environment-'))));
		for (const [file, source] of Object.entries(SOURCES)) write(file, source);
		symlinkSync(
			path.join(appDir, 'node_modules/.store/isolated'),
			path.join(appDir, 'node_modules/isolated'),
			'dir',
		);
		for (const name of ['react', 'react-dom', 'react-server-dom-parcel', '@ecopages/core', 'zod']) link(name);
		symlinkSync(
			realpathSync(path.resolve(PACKAGES, '..')),
			path.join(appDir, 'node_modules/@ecopages/react'),
			'dir',
		);
	});
	afterEach(() => {
		vi.unstubAllEnvs();
		rmSync(appDir, { recursive: true, force: true });
	});

	it('shares one database module between a page and its server components in production', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const appConfig = await createConfig('browser-build');
		const entry = path.join(appDir, 'src/pages/index.ts');
		await emitProductionServerModules({ appConfig, router: { templateRoutes: [{ filePath: entry }] } });
		await expectOneApp(await requireAppRuntime(appConfig).moduleLoader.importModule<Graph>(entry));
	});

	it('shares it in development, also once an edit rebuilds the page or the server components', async () => {
		vi.stubEnv('NODE_ENV', 'development');
		const graph = await attachDevServerGraph(await createConfig());
		const entry = path.join(appDir, 'src/pages/index.ts');
		const first = await graph.importModule<Graph>(entry);
		await expectOneApp(first);

		write('src/pages/index.ts', SOURCES['src/pages/index.ts'].replace('first', 'second'));
		graph.markDirty([entry]);
		const second = await graph.importModule<Graph>(entry);
		expect(second.label).toBe('second');
		expect(second.pool).toBe(first.pool);
		expect(second.feed.pool).toBe(first.pool);
		expect(second.feed.flight).toBe(first.feed.flight);

		write('src/feed.tsx', SOURCES['src/feed.tsx'].replace('<b>', '<b title="new">'));
		graph.markDirty([path.join(appDir, 'src/feed.tsx')]);
		const third = await graph.importModule<Graph>(entry);
		expect(await readFlight(third)).toContain('"title":"new"');
		expect(third.feed.pool).toBe(first.pool);
		expect(third.connections).toHaveLength(1);

		write('src/plain.tsx', `${SOURCES['src/plain.tsx']}export const Added = () => <i />;\n`);
		graph.markDirty([path.join(appDir, 'src/plain.tsx')]);
		const fourth = await graph.importModule<Graph>(entry);
		expect(Object.keys(fourth.feed.plain).sort()).toEqual(['Added', 'default']);
		expect(Object.keys(fourth.feed.stars).sort()).toEqual([
			'Added',
			'Button',
			'More',
			'Theme',
			'build',
			'kind',
			'pageOnly',
		]);
	});

	it.each([
		['absent', 'is not installed'],
		['opaque', 'makes its exports as it runs'],
	])('names the export to write when a client module exports all of %s, which %s', async (name) => {
		vi.stubEnv('NODE_ENV', 'development');
		write('src/stars.ts', `${SOURCES['src/stars.ts']}export * from '${name}';\n`);
		write('node_modules/opaque/package.json', JSON.stringify({ name: 'opaque', version: '1.0.0' }));
		write('node_modules/opaque/index.js', `module.exports = Object.fromEntries([['made', 1]]);\n`);
		const graph = await attachDevServerGraph(await createConfig());

		await expect(graph.importModule(path.join(appDir, 'src/pages/index.ts'))).rejects.toThrow(
			`export { Name } from '${name}'`,
		);
	});

	it('loads an island of a package beside code that asks whether React can make a context', async () => {
		vi.stubEnv('NODE_ENV', 'development');
		write(
			'node_modules/kit/server.js',
			`import * as React from 'react';\nimport { eco } from '@ecopages/core';\nexport const build = 'server';\nexport const context = React.createContext ? React.createContext('') : undefined;\nexport const Panel = eco.component({ island: true, render: () => null });\n`,
		);
		const graph = await attachDevServerGraph(await createConfig());

		const { feed } = await graph.importModule<Graph>(path.join(appDir, 'src/pages/index.ts'));
		expect(feed.build).toBe('server');
	});

	it('refers to a client module another plugin resolves an import to', async () => {
		vi.stubEnv('NODE_ENV', 'development');
		write('src/registry.ts', `export { Button as load } from 'content:button';\n`);
		const graph = await attachDevServerGraph(await createConfig());

		const { feed } = await graph.importModule<Graph>(path.join(appDir, 'src/pages/index.ts'));
		expect(isReference(feed.load)).toBe(true);
	});

	it('names the fix for an island with no name beside server code', async () => {
		vi.stubEnv('NODE_ENV', 'development');
		write(
			'src/registry.ts',
			`import { eco } from '@ecopages/core';\n${SOURCES['src/registry.ts']}export default eco.component({ island: true, render: () => null });\n`,
		);
		const graph = await attachDevServerGraph(await createConfig());

		await expect(graph.importModule(path.join(appDir, 'src/pages/index.ts'))).rejects.toThrow(
			'exports an island with no name. Write "export const Name',
		);
	});
});
