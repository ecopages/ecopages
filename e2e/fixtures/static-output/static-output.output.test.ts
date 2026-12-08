import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { startStaticExport, type StaticExport } from '../../utils/static-export.ts';

describe("An app with build.output: 'static' whose only generated routes are Generated Files", () => {
	let site: StaticExport;
	let distDir: string;

	beforeAll(async () => {
		site = await startStaticExport(import.meta.dirname);
		distDir = site.clientDir;
	});

	afterAll(async () => {
		await site?.stop();
		vi.unstubAllEnvs();
	});

	it('builds no server bundle', () => {
		expect(existsSync(path.join(path.dirname(distDir), 'server'))).toBe(false);
	});

	it('writes every Generated File into the static output', () => {
		expect(readFileSync(path.join(distDir, 'llms.txt'), 'utf8')).toContain('# Static output');
		expect(readFileSync(path.join(distDir, 'docs/guide/install.md'), 'utf8')).toBe('# guide/install\n');
		expect(existsSync(path.join(distDir, 'docs/internal/notes.md'))).toBe(false);
	});

	it('serves each file from the preview server with the content type of its extension', async () => {
		const llms = await fetch(`${site.origin}/llms.txt`);
		expect(llms.status).toBe(200);
		expect(llms.headers.get('Content-Type')).toMatch(/^text\/plain/u);

		const search = await fetch(`${site.origin}/search.json?q=ignored`);
		expect(search.headers.get('Content-Type')).toMatch(/^application\/json/u);
		expect(await search.json()).toEqual({ pages: ['/docs/guide/install', '/docs/internal/notes'] });

		const icon = await fetch(`${site.origin}/pixel.ico`);
		expect(icon.headers.get('Content-Type')).toBe('image/x-icon');
		expect([...new Uint8Array(await icon.arrayBuffer())]).toEqual([0, 1, 2, 255]);

		expect(await (await fetch(`${site.origin}/docs/guide/install.md`)).text()).toBe('# guide/install\n');
		expect((await fetch(`${site.origin}/docs/internal/notes.md`)).status).toBe(404);
	});
});
