import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { rolldown, type RolldownPlugin } from 'rolldown';
import { afterEach, describe, expect, it } from 'vitest';
import { path } from '@ecopages/file-system/path';
import { createBuildOnlyImportGuardPlugin } from './build-only-import-guard-plugin.ts';
import { createSsrScriptEntriesPlugin } from './ssr-script-entries-plugin.ts';

const roots: string[] = [];

function createApp(files: Record<string, string>): string {
	const root = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'build-only-guard-'))));
	roots.push(root);
	const packages: Record<string, string> = {
		'node_modules/@ecopages/image-processor/package.json': JSON.stringify({
			name: '@ecopages/image-processor',
			exports: { '.': { default: './src/index.ts' }, './runtime': { default: './src/runtime.ts' } },
		}),
		'node_modules/@ecopages/image-processor/src/runtime.ts': 'export const encode = (width: number) => width;\n',
		'node_modules/@ecopages/image-processor/src/index.ts': "export * from './image-processor.ts';\n",
		'node_modules/@ecopages/image-processor/src/image-processor.ts':
			"import type { Sharp } from 'sharp-types';\nimport sharp from 'sharp';\nexport const process = (image: Sharp) => sharp(image);\n",
	};
	for (const [relative, content] of Object.entries({ ...packages, ...files })) {
		const file = path.join(root, relative);
		mkdirSync(path.dirname(file), { recursive: true });
		writeFileSync(file, content);
	}
	return root;
}

/**
 * Builds the app's entries as the server graph does, keeping every package external. A start loads `startEntries`,
 * every input unless given.
 */
async function buildServerGraph(
	root: string,
	input: Record<string, string>,
	startEntries: readonly string[] = Object.values(input),
	extraPlugins: RolldownPlugin[] = [],
): Promise<void> {
	const bundle = await rolldown({
		input: Object.fromEntries(Object.entries(input).map(([name, file]) => [name, path.join(root, file)])),
		cwd: root,
		platform: 'node',
		external: (id) => !/^[./\0]/u.test(id) && !path.isAbsolute(id),
		plugins: [
			...extraPlugins,
			createBuildOnlyImportGuardPlugin({
				appRoot: root,
				configModule: path.join(root, 'eco.config.ts'),
				startEntries: () => startEntries.map((file) => path.join(root, file)),
			}),
		],
	});
	try {
		await bundle.generate({ format: 'esm', preserveModules: true, preserveModulesRoot: root });
	} finally {
		await bundle.close();
	}
}

afterEach(() => {
	for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('createBuildOnlyImportGuardPlugin', () => {
	it('fails naming the chain when app code reaches a build-only package through the config and an Ecopages package', async () => {
		const root = createApp({
			'eco.config.ts':
				"import { process } from '@ecopages/image-processor';\nexport const siteName = 'Shop';\nexport default { process };\n",
			'src/lib/site.ts': "import { siteName } from '../../eco.config.ts';\nexport const title = siteName;\n",
			'app.ts': "import { title } from './src/lib/site.ts';\nexport default title;\n",
		});

		await expect(buildServerGraph(root, { app: 'app.ts', 'eco.config': 'eco.config.ts' })).rejects.toThrow(
			'app.ts imports src/lib/site.ts, which imports eco.config.ts, which imports @ecopages/image-processor, which imports sharp. A production start loads every module app code imports',
		);
	});

	it('names a build-only package the config imports itself, through the modules it imports', async () => {
		const root = createApp({
			'markdown.ts': "export { default as rehypePrettyCode } from 'rehype-pretty-code';\n",
			'eco.config.ts':
				"import { rehypePrettyCode } from './markdown.ts';\nexport default { rehypePrettyCode };\n",
			'src/pages/index.ts': "import config from '../../eco.config.ts';\nexport default config;\n",
		});

		await expect(buildServerGraph(root, { index: 'src/pages/index.ts' })).rejects.toThrow(
			'src/pages/index.ts imports eco.config.ts, which imports markdown.ts, which imports rehype-pretty-code.',
		);
	});

	it('passes a build-only package app code imports itself, a runtime Ecopages export, and a config no app module imports', async () => {
		const root = createApp({
			'eco.config.ts': "import { process } from '@ecopages/image-processor';\nexport default { process };\n",
			'src/pages/dynamic.ts': "import { unified } from 'unified';\nexport default unified;\n",
			'src/api/upload.ts':
				"import type { ImageMap } from '@ecopages/image-processor';\nimport { encode } from '@ecopages/image-processor/runtime';\nimport sharp from 'sharp';\nexport default (map: ImageMap) => [encode, sharp, map];\n",
		});

		await expect(
			buildServerGraph(root, {
				'eco.config': 'eco.config.ts',
				dynamic: 'src/pages/dynamic.ts',
				upload: 'src/api/upload.ts',
			}),
		).resolves.toBeUndefined();
	});

	it('fails naming the build entry when app code imports an Ecopages export that reaches a build-only package', async () => {
		const root = createApp({
			'src/lib/images.ts': "export { process } from '@ecopages/image-processor';\n",
			'src/api/upload.ts': "import { process } from '../lib/images.ts';\nexport default process;\n",
		});

		await expect(buildServerGraph(root, { upload: 'src/api/upload.ts' })).rejects.toThrow(
			'src/api/upload.ts imports src/lib/images.ts, which imports @ecopages/image-processor, which imports sharp. A production start loads every module app code imports, so it would load this build-only package. @ecopages/image-processor is a build entry: import the value from a runtime export of the package, or move it into a module of the app.',
		);
	});

	it('passes a build entry that only a Generated File reaches, which a start never loads, and still guards the Pages', async () => {
		const root = createApp({
			'src/lib/images.ts': "export { process } from '@ecopages/image-processor';\n",
			'src/pages/feed.xml.file.ts': "import { process } from '../lib/images.ts';\nexport default process;\n",
			'src/pages/index.ts': "import { process } from '../lib/images.ts';\nexport default process;\n",
		});

		await expect(buildServerGraph(root, { feed: 'src/pages/feed.xml.file.ts' })).resolves.toBeUndefined();
		await expect(
			buildServerGraph(root, { feed: 'src/pages/feed.xml.file.ts', index: 'src/pages/index.ts' }),
		).rejects.toThrow('src/pages/index.ts imports src/lib/images.ts, which imports @ecopages/image-processor');
	});

	it('walks from the start entries, not from every module the graph makes an entry', async () => {
		const root = createApp({
			'src/lib/images.ts': "export { process } from '@ecopages/image-processor';\n",
			'src/pages/feed.xml.file.ts': "import { process } from '../lib/images.ts';\nexport default process;\n",
			'src/pages/index.ts': "export default 'home';\n",
			'src/pages/gallery.ts': "import { process } from '../lib/images.ts';\nexport default process;\n",
		});
		const input = { feed: 'src/pages/feed.xml.file.ts', images: 'src/lib/images.ts', index: 'src/pages/index.ts' };

		await expect(
			buildServerGraph(root, input, ['src/pages/feed.xml.file.ts', 'src/pages/index.ts']),
		).resolves.toBeUndefined();
		await expect(
			buildServerGraph(root, { ...input, gallery: 'src/pages/gallery.ts' }, [
				'src/pages/feed.xml.file.ts',
				'src/pages/index.ts',
				'src/pages/gallery.ts',
			]),
		).rejects.toThrow('src/pages/gallery.ts imports src/lib/images.ts, which imports @ecopages/image-processor');
	});

	it('fails when an ssr script declared by package specifier reaches a build-only package', async () => {
		const root = createApp({
			'src/pages/index.ts':
				"export default { dependencies: { scripts: [{ src: '@ecopages/image-processor', ssr: true }] } };\n",
		});

		await expect(
			buildServerGraph(
				root,
				{ index: 'src/pages/index.ts' },
				['src/pages/index.ts', 'node_modules/@ecopages/image-processor/src/index.ts'],
				[createSsrScriptEntriesPlugin(root)],
			),
		).rejects.toThrow(
			/node_modules\/@ecopages\/image-processor\/src\/index\.ts imports @ecopages\/image-processor, which imports sharp/,
		);
	});

	it('fails when a start entry is not in the graph, rather than check less', async () => {
		const root = createApp({ 'src/pages/index.ts': "export default 'home';\n" });

		await expect(
			buildServerGraph(root, { index: 'src/pages/index.ts' }, ['src/pages/index.ts', 'src/pages/missing.ts']),
		).rejects.toThrow('found no module for the start entry');
	});
});
