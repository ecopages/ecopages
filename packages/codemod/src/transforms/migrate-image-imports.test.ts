import { spawnSync } from 'node:child_process';
import {
	cpSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import jscodeshift from 'jscodeshift';
import { afterEach, describe, expect, it } from 'vitest';
import transform, { type ImageImportOptions } from './migrate-image-imports.ts';
import { oldImageName } from './image-catalog.ts';

const fixturesDir = fileURLToPath(new URL('./__fixtures__/migrate-image-imports', import.meta.url));
const cli = fileURLToPath(new URL('../cli.ts', import.meta.url));
const j = jscodeshift.withParser('tsx');

const folders: string[] = [];

/** An app with `files`, given by path, and empty images. */
function createApp(files: Record<string, string>, images: string[] = ['src/images/plant.jpg']): string {
	const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'image-imports-')));
	folders.push(root);
	const all = { 'eco.config.ts': CONFIG, ...files, ...Object.fromEntries(images.map((image) => [image, ''])) };
	for (const [file, text] of Object.entries(all)) {
		mkdirSync(path.join(root, path.dirname(file)), { recursive: true });
		writeFileSync(path.join(root, file), text);
	}
	return root;
}

const CONFIG = `import path from 'node:path';
import { defineConfig } from '@ecopages/core/config';
import { imageProcessorPlugin } from '@ecopages/image-processor';

export default defineConfig({
	processors: [imageProcessorPlugin({ options: { sourceDir: path.resolve(import.meta.dirname, 'src/images') } })],
});
`;

const JSX_COMPONENT = "import { EcoImage } from '@ecopages/image-processor/component/jsx';";

function migrate(root: string, file: string, options: ImageImportOptions = {}) {
	const reports: string[] = [];
	const target = path.join(root, file);
	const source = readFileSync(target, 'utf-8');
	const report = (message: string) => void reports.push(message);
	const output = transform({ path: target, source }, { j, jscodeshift: j, stats: () => {}, report }, options);
	return { output: output ?? source, reports };
}

const migrateSource = (source: string, images?: string[], file = 'src/pages/index.tsx') =>
	migrate(createApp({ [file]: source }, images), file);

afterEach(() => {
	for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

const listFiles = (directory: string) =>
	readdirSync(directory, { recursive: true, withFileTypes: true })
		.filter((entry) => entry.isFile())
		.map((entry) => path.relative(directory, path.join(entry.parentPath, entry.name)))
		.sort();

describe('migrate-image-imports', () => {
	it.each([
		['react', ['src/images/logo-on-gh-dark.png']],
		['lit-jsx', ['src/images/logo-on-gh-dark.png']],
		['react-better-auth', []],
		[
			'blog-jsx',
			[
				'src/images/ezi-76GU53nkLSU-unsplash.jpg',
				'src/images/theodore-poncet-QZePhoGqD7w-unsplash.jpg',
				'src/images/urban-vintage-78A265wPiO4-unsplash.jpg',
			],
		],
		['kitchen-sink', ['src/images/kita-kamakura.png']],
	])('migrates the files of %s from the command line', (app, images) => {
		const root = createApp({}, images);
		cpSync(path.join(fixturesDir, app, 'input'), root, { recursive: true });

		const run = spawnSync(process.execPath, [cli, 'migrate-image-imports', '--run-in-band'], {
			cwd: root,
			encoding: 'utf-8',
		});

		expect(run.status, run.stderr).toBe(0);
		const expected = path.join(fixturesDir, app, 'output');
		const files = listFiles(path.join(fixturesDir, app, 'input'));
		expect(Object.fromEntries(files.map((file) => [file, readFileSync(path.join(root, file), 'utf-8')]))).toEqual(
			Object.fromEntries(files.map((file) => [file, readFileSync(path.join(expected, file), 'utf-8')])),
		);
	});

	it.each([
		['ezi-76GU53nkLSU-unsplash.jpg', 'ezi76Gu53NklsuUnsplashJpg'],
		['theodore-poncet-QZePhoGqD7w-unsplash.jpg', 'theodorePoncetQzephogqd7WUnsplashJpg'],
		['logo-on-gh-dark.png', 'logoOnGhDarkPng'],
		['Hero_Image 2.webp', 'heroImage2Webp'],
	])('names %s as the removed module did', (file, name) => {
		expect(oldImageName(file)).toBe(name);
	});

	it('keeps an alias and the quotes, and removes the props that are gone', () => {
		const { output, reports } = migrateSource(`${JSX_COMPONENT}
import { plantJpg as plant } from "ecopages:images";
export const Card = () => <EcoImage {...plant} alt="" layout="constrained" unstyled width={600} />;
`);

		expect(output).toBe(`${JSX_COMPONENT}
import plant from "../images/plant.jpg";
export const Card = () => <EcoImage src={plant} alt="" width={600} />;
`);
		expect(reports).toEqual([]);
	});

	it('leaves and reports a name that could mean two files', () => {
		const source = `import { plantJpg } from 'ecopages:images';\nconsole.log(plantJpg);\n`;

		const { output, reports } = migrateSource(source, ['src/images/a/plant.jpg', 'src/images/b/plant.jpg']);

		expect(output).toBe(source);
		expect(reports[0]).toMatch(/plantJpg is left: it could be .*a\/plant\.jpg or .*b\/plant\.jpg/);
	});

	it('keeps the import of a name that has no file beside the ones that have', () => {
		const { output, reports } = migrateSource(`import { plantJpg, goneJpg } from 'ecopages:images';\n`);

		expect(output).toBe(
			`import plantJpg from '../images/plant.jpg';\nimport { goneJpg } from 'ecopages:images';\n`,
		);
		expect(reports.join('\n')).toContain('goneJpg is left');
	});

	it('gives the images of a namespace names the file does not use', () => {
		const { output } = migrateSource(`${JSX_COMPONENT}
import * as images from 'ecopages:images';
const plantJpg = 'taken';
export const Card = () => <EcoImage {...images.plantJpg} alt={plantJpg} />;
`);

		expect(output).toBe(`${JSX_COMPONENT}
import plantJpg2 from '../images/plant.jpg';
const plantJpg = 'taken';
export const Card = () => <EcoImage src={plantJpg2} alt={plantJpg} />;
`);
	});

	it('leaves and reports a namespace read by a computed name', () => {
		const source = `import * as images from 'ecopages:images';\nexport const pick = (name: string) => images[name];\n`;

		const { output, reports } = migrateSource(source);

		expect(output).toBe(source);
		expect(reports[0]).toBe('line 2: images is left: import each image this needs by its file.');
	});

	it('rewrites reads of the attributes, and reports the ones that are gone', () => {
		const { output, reports } = migrateSource(`import { plantJpg } from 'ecopages:images';
export const url = plantJpg.attributes.src;
export const sizes = plantJpg.attributes.sizes;
export const all = plantJpg.variants;
`);

		expect(output).toBe(`import plantJpg from '../images/plant.jpg';
export const url = plantJpg.src;
export const sizes = plantJpg.sizes;
export const all = plantJpg.variants;
`);
		expect(reports).toEqual([
			'line 3: plantJpg.sizes is gone: an image has src, width, height and srcset.',
			'line 4: plantJpg.variants is gone: an image has src, width, height and srcset.',
		]);
	});

	it('migrates the call form of the html component', () => {
		const { output } = migrateSource(
			`import { EcoImage } from '@ecopages/image-processor/component/html';
import { plantJpg } from 'ecopages:images';
export const image = EcoImage({ ...plantJpg, layout: 'constrained', alt: 'A plant' });
`,
			undefined,
			'src/pages/index.ts',
		);

		expect(output).toContain("EcoImage({ src: plantJpg, alt: 'A plant' })");
	});

	it.each([
		['layout="full-width" height={420}', '{ width: 100%; height: 420px; object-fit: cover }'],
		['aspectRatio="16/9"', '{ aspect-ratio: 16/9; object-fit: cover }'],
		['layout={mode}', 'write CSS for the layouts this image had'],
		['staticVariant="sm"', 'staticVariant="sm" is gone'],
	])('says what stands for %s', (props, message) => {
		const { reports } = migrateSource(`${JSX_COMPONENT}
import { plantJpg } from 'ecopages:images';
export const Card = ({ mode }) => <EcoImage {...plantJpg} alt="" ${props} />;
`);

		expect(reports.join('\n')).toContain(message);
	});

	it('leaves a code block of an MDX file and reports it', () => {
		const block = "```tsx\nimport { plantJpg } from 'ecopages:images';\n```\n";
		const { output, reports } = migrateSource(
			`${JSX_COMPONENT}\nimport { plantJpg } from 'ecopages:images';\n\n<EcoImage {...plantJpg} alt="A > B" />\n\n${block}`,
			undefined,
			'src/pages/plant.mdx',
		);

		expect(output).toBe(
			`${JSX_COMPONENT}\nimport plantJpg from '../images/plant.jpg';\n\n<EcoImage src={plantJpg} alt="A > B" />\n\n${block}`,
		);
		expect(reports).toEqual(['line 7: ecopages:images is gone; import the file of each image.']);
	});

	it('removes the imports and constants only the old options needed', () => {
		const config = CONFIG.replace('export default', 'const appRoot = process.cwd();\n\nexport default').replace(
			'import.meta.dirname',
			'appRoot',
		);

		const { output, reports } = migrate(createApp({ 'eco.config.ts': config }), 'eco.config.ts');

		expect(output).toBe(`import { defineConfig } from '@ecopages/core/config';
import { imageProcessorPlugin } from '@ecopages/image-processor';

export default defineConfig({
	processors: [imageProcessorPlugin()],
});
`);
		expect(reports).toEqual([]);
	});

	it('reports a publicPath on another host', () => {
		const config = CONFIG.replace('options: {', "options: { publicPath: 'https://cdn.example.com/images',");

		const { output, reports } = migrate(createApp({ 'eco.config.ts': config }), 'eco.config.ts');

		expect(output).not.toContain('cdn.example.com');
		expect(reports[0]).toContain("publicPath 'https://cdn.example.com/images' is gone");
	});

	it('reads the folder of the images from the command line when the config does not show it', () => {
		const config = CONFIG.replace("path.resolve(import.meta.dirname, 'src/images')", 'imagesFolder()');
		const source = `import { plantJpg } from 'ecopages:images';\n`;
		const root = createApp({ 'eco.config.ts': config, 'src/pages/index.tsx': source });

		expect(migrate(root, 'src/pages/index.tsx').reports[0]).toContain('pass --images=<folder>');
		expect(migrate(root, 'src/pages/index.tsx', { images: path.join(root, 'src/images') }).output).toBe(
			`import plantJpg from '../images/plant.jpg';\n`,
		);
	});

	it('changes nothing the second time', () => {
		const root = createApp({
			'src/pages/index.tsx': `${JSX_COMPONENT}\nimport { plantJpg } from 'ecopages:images';\nexport const Card = () => <EcoImage {...plantJpg} alt="" />;\n`,
		});
		for (const file of ['src/pages/index.tsx', 'eco.config.ts']) {
			const { output } = migrate(root, file);
			writeFileSync(path.join(root, file), output);

			expect(migrate(root, file)).toEqual({ output, reports: [] });
		}
	});
});
