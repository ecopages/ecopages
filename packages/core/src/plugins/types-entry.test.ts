import fs from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DeclaringProcessor } from '../__fixtures__/stylesheets/declaring-processor.ts';
import { setupAppRuntimePlugins } from '../build/build-adapter.ts';
import type { AppTypes, AppTypesContext } from './app-types.ts';
import { defineIntegration } from './define-integration.ts';
import type { AnyIntegrationPlugin } from './integration-plugin.ts';
import { Processor } from './processor.ts';
import { finalizeEcoPagesConfig } from '../config/assembly/finalize-config.ts';
import { TYPES_ENTRY_PATH, writeTypesEntry } from './types-entry.ts';

let rootDir: string;

beforeEach(() => {
	rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'types-entry-')));
});

afterEach(() => {
	fs.rmSync(rootDir, { recursive: true, force: true });
});

/** Declares what `setup()` loaded, as the image and content Processors do. */
class LoadingProcessor extends Processor {
	names: string[] = [];

	constructor() {
		super({ name: 'loading' });
	}

	override async setup(): Promise<void> {
		this.names = ['first'];
	}

	override appTypes({ specifierOf }: AppTypesContext): AppTypes {
		const names = this.names.map((name) => `\texport const ${name}: import('${specifierOf('./schemas/a')}').A;`);
		return {
			references: ['loading/types', '@ecopages/core/env'],
			declarations: `declare module 'app:data' {\n${names.join('\n')}\n}\n`,
		};
	}
}

function typedIntegration(): AnyIntegrationPlugin {
	const { Plugin } = defineIntegration({
		module: 'typed/serve',
		createServeIntegration: () => ({
			name: 'typed',
			extensions: ['.typed.tsx'],
			renderer: () => {
				throw new Error('This test renders no Page.');
			},
			bundlesPageDependencies: false,
			acceptsParams: false,
			integrationDependencies: [],
		}),
	});
	return new (class extends Plugin {
		override appTypes(): AppTypes {
			return {
				references: ['typed/declarations'],
				fileTypes: { '.mdx': 'export const owner: 1;', '.docs.mdx': 'export const owner: 2;' },
			};
		}
	})();
}

async function setUp(options: { integrations?: AnyIntegrationPlugin[]; processors?: Processor[] } = {}) {
	const appConfig = await finalizeEcoPagesConfig({ rootDir, integrations: [], processors: [], ...options });
	await setupAppRuntimePlugins({ appConfig });
	return appConfig;
}

const entryPath = () => path.join(rootDir, TYPES_ENTRY_PATH);
const readEntry = () => fs.readFileSync(entryPath(), 'utf8');
const readReferences = () => [...readEntry().matchAll(/<reference types="([^"]+)" \/>/gu)].map(([, name]) => name);

describe('the types entry', () => {
	it('references the types of core and of what the config lists, and drops them with it', async () => {
		await setUp({ integrations: [typedIntegration()], processors: [new LoadingProcessor()] });
		expect(readReferences()).toEqual([
			'@ecopages/core/declarations',
			'@ecopages/core/env',
			'typed/declarations',
			'loading/types',
		]);

		await setUp();
		expect(readReferences()).toEqual(['@ecopages/core/declarations', '@ecopages/core/env']);
		expect(readEntry()).not.toContain('app:data');
	});

	it('declares what setup loaded and names app files relative to the entry', async () => {
		await setUp({ processors: [new LoadingProcessor()] });
		expect(readEntry()).toContain(`export const first: import('../schemas/a').A;`);
	});

	it('declares the longest of two overlapping extensions first, since TypeScript takes the first match', async () => {
		await setUp({ integrations: [typedIntegration()] });
		expect(readEntry().match(/declare module "[^"]+"/gu)).toEqual([
			`declare module "*.docs.mdx"`,
			`declare module "*.mdx"`,
		]);
	});

	it.runIf(process.platform === 'win32')('names a file on another drive by its absolute path', async () => {
		const appConfig = await setUp();
		appConfig.integrations.push(
			Object.assign(typedIntegration(), {
				appTypes: ({ specifierOf }: AppTypesContext) => ({ declarations: `// ${specifierOf('Q:/shared/a')}` }),
			}),
		);
		writeTypesEntry(appConfig);
		expect(readEntry()).toContain('// Q:/shared/a');
	});

	it('declares the stylesheet extensions of a Processor from its capabilities', async () => {
		await setUp({ processors: [new DeclaringProcessor()] });
		expect(readEntry().match(/declare module "[^"]+"/gu)).toEqual([
			`declare module "*.module.scss"`,
			`declare module "*.scss"`,
		]);
	});

	it('is rewritten only when its content changes', async () => {
		const processor = new LoadingProcessor();
		const appConfig = await setUp({ processors: [processor] });
		const old = new Date(0);
		fs.utimesSync(entryPath(), old, old);

		writeTypesEntry(appConfig);
		expect(fs.statSync(entryPath()).mtimeMs).toBe(0);

		processor.names.push('second');
		writeTypesEntry(appConfig);
		expect(readEntry()).toContain('export const second');
	});
});
