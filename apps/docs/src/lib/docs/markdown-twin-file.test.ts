import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import type { EcoPagesAppConfig } from '@ecopages/core';

vi.mock('ecopages:content/docs', () => ({
	entries: [
		{ slug: 'core/routing', segments: ['core', 'routing'] },
		{ slug: 'server/endpoint-files', segments: ['server', 'endpoint-files'], llms: undefined },
		{ slug: 'core/hidden', segments: ['core', 'hidden'], llms: false },
	],
}));

/** The twin reads the docs from the folder `ecopages build` runs in, the docs app. */
vi.spyOn(process, 'cwd').mockReturnValue(fileURLToPath(new URL('../../../', import.meta.url)));
const { default: markdownTwins } = await import('../../pages/docs/[...slug].md.file.ts');

describe('the docs Markdown twin Generated File', () => {
	it('lists the pages that are not excluded from llms.txt, and leaves out `llms: false`', async () => {
		expect(
			await markdownTwins.paths?.({ appConfig: {} as EcoPagesAppConfig, runtimeOrigin: 'http://localhost' }),
		).toEqual([{ params: { slug: ['core', 'routing'] } }, { params: { slug: ['server', 'endpoint-files'] } }]);
	});

	it('writes the Markdown source of a listed page', async () => {
		const content = await markdownTwins.content({
			params: { slug: ['core', 'routing'] },
			appConfig: {} as EcoPagesAppConfig,
		});

		expect(content).toMatch(/^---\n[\s\S]*title: "Routing"/u);
	});
});
