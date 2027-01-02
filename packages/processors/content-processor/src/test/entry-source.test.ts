import { randomUUID } from 'node:crypto';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, test } from 'vitest';
import { finalizeEcoPagesConfig } from '@ecopages/core/config';
import { fileSystem } from '@ecopages/file-system';
import { CONTENT_PROCESSOR_NAME } from '../constants.ts';
import { readContentEntrySource } from '../entry-source.ts';
import { contentProcessorPlugin } from '../plugin.ts';
import { testContentSchema } from './test-schema.ts';
import { contentIntegration } from './content-integration.ts';

const tempRoots: string[] = [];

afterEach(() => {
	for (const root of tempRoots.splice(0)) fileSystem.remove(root);
});

async function createApp(files: Record<string, string>) {
	const rootDir = path.join(os.tmpdir(), `ecopages-entry-source-${randomUUID()}`);
	tempRoots.push(rootDir);
	for (const [file, content] of Object.entries(files)) {
		fileSystem.ensureDir(path.dirname(path.join(rootDir, file)));
		fileSystem.write(path.join(rootDir, file), content);
	}
	const plugin = contentProcessorPlugin({
		options: { collections: { docs: { contentDir: 'content/docs', schema: testContentSchema } } },
	});
	const appConfig = await finalizeEcoPagesConfig({
		integrations: [contentIntegration()],
		rootDir,
		baseUrl: 'http://localhost:3000',
		processors: [plugin],
	});
	plugin.setContext(appConfig);
	return { appConfig, rootDir };
}

const intro = '---\ntitle: Intro\ndescription: Welcome\n---\n# Intro\n';

describe('readContentEntrySource', () => {
	test('reads the file and source of an entry through the app content processor, as the file is now', async () => {
		const { appConfig, rootDir } = await createApp({ 'src/content/docs/guide/intro.mdx': intro });

		const filePath = path.join(rootDir, 'src/content/docs/guide/intro.mdx');
		expect(await readContentEntrySource(appConfig, 'docs', 'guide/intro')).toEqual({ filePath, source: intro });

		fileSystem.write(filePath, `${intro}\nEdited.\n`);
		expect((await readContentEntrySource(appConfig, 'docs', 'guide/intro')).source).toContain('Edited.');
	});

	test('fails for an unknown slug or collection', async () => {
		const { appConfig } = await createApp({ 'src/content/docs/intro.mdx': intro });

		await expect(readContentEntrySource(appConfig, 'docs', 'missing')).rejects.toThrow(
			'Unknown content entry: missing',
		);
		await expect(readContentEntrySource(appConfig, 'blog', 'intro')).rejects.toThrow(
			'Unknown content collection: blog',
		);
	});

	test('fails naming the fix when the app has no content processor, or one without the brand under its name', async () => {
		const { appConfig } = await createApp({ 'src/content/docs/intro.mdx': intro });
		const unbranded = {
			name: CONTENT_PROCESSOR_NAME,
			readEntrySource: async () => ({ filePath: '/x.mdx', source: '' }),
		};

		for (const processors of [new Map(), new Map([[CONTENT_PROCESSOR_NAME, unbranded]])]) {
			await expect(readContentEntrySource({ ...appConfig, processors }, 'docs', 'intro')).rejects.toThrow(
				'Add contentProcessorPlugin() to processors',
			);
		}
	});
});
