import { afterEach, describe, expect, it } from 'vitest';
import { fileSystem } from '../packages/file-system/src/index.ts';
import { path } from '../packages/file-system/src/path.ts';
import { generatedPageRoute, generatePagesApp } from './generate-pages-app.mjs';

describe('generatePagesApp', () => {
	const dirs: string[] = [];

	afterEach(() => {
		for (const dir of dirs.splice(0)) fileSystem.remove(dir);
	});

	function generate(pages: number) {
		const outDir = path.join(fileSystem.mkdtemp(path.join(fileSystem.tempDir(), 'eco-generated-test-')), 'app');
		dirs.push(path.dirname(outDir));
		return generatePagesApp({ pages, outDir });
	}

	it('writes one Page per route in sections of 100, and an index that links every one', () => {
		const appDir = generate(250);

		expect(generatedPageRoute(0)).toBe('/s00/p0000');
		expect(generatedPageRoute(249)).toBe('/s02/p0249');
		for (const index of [0, 99, 100, 249]) {
			const route = generatedPageRoute(index);
			const page = fileSystem.readFileSync(path.join(appDir, `src/pages${route}.kita.tsx`));
			expect(page).toContain(`<h1>Generated page ${String(index).padStart(4, '0')}</h1>`);
		}
		expect(fileSystem.exists(path.join(appDir, `src/pages${generatedPageRoute(250)}.kita.tsx`))).toBe(false);
		const index = fileSystem.readFileSync(path.join(appDir, 'src/pages/index.kita.tsx'));
		expect(index.match(/<a href="/g)).toHaveLength(250);
		expect(fileSystem.readFileSync(path.join(appDir, 'eco.config.ts'))).toContain("from './src/lib/site'");
		expect(fileSystem.exists(path.join(appDir, 'node_modules/@ecopages/kitajs/package.json'))).toBe(true);
	});

	it("writes to a temp folder of this checkout's own, linked to this checkout's packages", () => {
		const appDir = generatePagesApp({ pages: 2 });
		dirs.push(appDir);

		expect(path.basename(appDir)).toMatch(/^ecopages-generated-2-[0-9a-f]{8}$/);
		expect(fileSystem.realpath(path.join(appDir, 'node_modules/@ecopages/core'))).toBe(
			fileSystem.realpath(path.join(import.meta.dirname, '../packages/core')),
		);
	});

	it("links a package again when the app's link points at another checkout's copy", () => {
		const appDir = generate(1);
		const core = path.join(appDir, 'node_modules/@ecopages/core');
		const otherCheckout = path.join(path.dirname(appDir), 'other-checkout-core');
		fileSystem.ensureDir(otherCheckout);
		fileSystem.remove(core);
		fileSystem.linkDirectory(otherCheckout, core);

		generatePagesApp({ pages: 1, outDir: appDir });

		expect(fileSystem.realpath(core)).toBe(fileSystem.realpath(path.join(import.meta.dirname, '../packages/core')));
		expect(fileSystem.exists(otherCheckout)).toBe(true);
	});

	it('leaves files that already hold the right content untouched when it writes again', () => {
		const appDir = generate(3);
		const layout = path.join(appDir, 'src/layouts/base-layout.kita.tsx');
		const page = path.join(appDir, `src/pages${generatedPageRoute(0)}.kita.tsx`);
		const layoutWritten = fileSystem.stat(layout).mtimeMs;
		fileSystem.write(page, 'changed');

		generatePagesApp({ pages: 3, outDir: appDir });

		expect(fileSystem.stat(layout).mtimeMs).toBe(layoutWritten);
		expect(fileSystem.readFileSync(page)).toContain('<h1>Generated page 0000</h1>');
	});
});
