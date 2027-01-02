import { spawnSync } from 'node:child_process';
import {
	chmodSync,
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	statSync,
	symlinkSync,
	writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import jscodeshift from 'jscodeshift';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { run as runCli } from '../cli.ts';
import transform, { type ImageImportOptions } from './migrate-image-imports.ts';
import { oldImageName } from './image-catalog.ts';
import { findModulesImportingImages } from './images-imports.ts';

vi.mock(import('node:child_process'), { spy: true });

const fixturesDir = fileURLToPath(new URL('./__fixtures__/migrate-image-imports', import.meta.url));
const cli = fileURLToPath(new URL('../cli.ts', import.meta.url));
const j = jscodeshift.withParser('tsx');

/** The command starts three processes in turn; the margin covers a busy machine, where one run has taken 27 seconds. */
const COMMAND_TIMEOUT_MS = 60_000;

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

/** Whether the file can be read, as it still can after `chmod` for an administrator or on Windows. */
function isReadable(file: string): boolean {
	try {
		readFileSync(file);
		return true;
	} catch {
		return false;
	}
}

afterEach(() => {
	for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

const listFiles = (directory: string) =>
	readdirSync(directory, { recursive: true, withFileTypes: true })
		.filter((entry) => entry.isFile())
		.map((entry) => path.relative(directory, path.join(entry.parentPath, entry.name)))
		.sort();

/** The files jscodeshift would read for a path it is given. */
function filesAt(target: string): string[] {
	if (!existsSync(target)) return [];
	if (!statSync(target).isDirectory()) return [target];
	return listFiles(target).map((file) => path.join(target, file));
}

/** One jscodeshift run the command asked for: its options, and the paths it was given. */
type Pass = { options: string[]; paths: string[] };

/** What jscodeshift does with the arguments of a pass, with the transform applied in this process. */
function applyPass(root: string, { options, paths }: Pass) {
	if (options.includes('--dry')) return;
	const flag = (name: string) => options.findLast((option) => option.startsWith(`${name}=`))?.slice(name.length + 1);
	const extensions = flag('--extensions')!.split(',');
	const phase = flag('--phase') as ImageImportOptions['phase'];
	for (const file of paths.flatMap((target) => filesAt(path.resolve(root, target)))) {
		if (!extensions.includes(path.extname(file).slice(1))) continue;
		writeFileSync(file, migrate(root, path.relative(root, file), { phase }).output);
	}
}

/**
 * Runs the command in this process from `root`, with no jscodeshift process.
 *
 * @remarks
 * The command decides which passes run, over which paths and with which options; each is applied by
 * {@link applyPass}. The process runs below cover how jscodeshift reads those arguments and how it exits.
 */
function runCommand(root: string, ...args: string[]) {
	const passes: Pass[] = [];
	let stderr = '';
	const spies = [
		vi.spyOn(process, 'cwd').mockReturnValue(root),
		vi.spyOn(process.stdout, 'write').mockReturnValue(true),
		vi.spyOn(process.stderr, 'write').mockImplementation((text) => {
			stderr += String(text);
			return true;
		}),
	];
	const spawn = vi.mocked(spawnSync).mockImplementation(((_command: string, argv: string[]) => {
		const phaseAt = argv.findIndex((arg) => arg.startsWith('--phase='));
		const pass = { options: argv.slice(1, phaseAt + 1), paths: argv.slice(phaseAt + 1) };
		passes.push(pass);
		applyPass(root, pass);
		return { status: 0 };
	}) as unknown as typeof spawnSync);
	try {
		return { status: runCli(['migrate-image-imports', ...args]), stderr, passes };
	} finally {
		for (const spy of [...spies, spawn]) spy.mockRestore();
	}
}

/** Runs the command as a user does, in a process of its own. */
const runProcess = (root: string, ...args: string[]) =>
	spawnSync(process.execPath, [cli, 'migrate-image-imports', ...args, '--run-in-band'], {
		cwd: root,
		encoding: 'utf-8',
	});

/** An app made of the input of the fixture `name`. */
function createFixtureApp(name: string, images: string[]): string {
	const root = createApp({}, images);
	cpSync(path.join(fixturesDir, name, 'input'), root, { recursive: true });
	return root;
}

function expectFixtureOutput(root: string, name: string) {
	const expected = path.join(fixturesDir, name, 'output');
	const files = listFiles(path.join(fixturesDir, name, 'input'));
	expect(Object.fromEntries(files.map((file) => [file, readFileSync(path.join(root, file), 'utf-8')]))).toEqual(
		Object.fromEntries(files.map((file) => [file, readFileSync(path.join(expected, file), 'utf-8')])),
	);
}

describe('migrate-image-imports', () => {
	it.each([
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
	])('migrates the files of %s', (app, images) => {
		const root = createFixtureApp(app, images);

		const run = runCommand(root);

		expect(run.status, run.stderr).toBe(0);
		expectFixtureOutput(root, app);
	});

	it(
		'migrates the files of react from the command line',
		() => {
			const root = createFixtureApp('react', ['src/images/logo-on-gh-dark.png']);

			const run = runProcess(root);

			expect(run.status, run.stderr).toBe(0);
			expectFixtureOutput(root, 'react');
		},
		COMMAND_TIMEOUT_MS,
	);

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

	it('migrates optional reads of a namespace and of an image', () => {
		const { output, reports } = migrateSource(`import * as images from 'ecopages:images';
export const cover = images?.plantJpg;
export const url = images.plantJpg?.attributes?.src;
`);

		expect(output).toBe(`import plantJpg from '../images/plant.jpg';
export const cover = plantJpg;
export const url = plantJpg?.src;
`);
		expect(reports).toEqual([
			'line 2: plantJpg is passed on here. It is now { src, width, height, srcset }; give it to EcoImage as src.',
		]);
	});

	it('migrates a namespace beside a key and an attribute with its name', () => {
		const { output, reports } = migrateSource(`import * as images from 'ecopages:images';
const gallery = { images: [images.plantJpg.attributes.src] };
export const Page = () => <Gallery images={[images.plantJpg.attributes.src]} {...gallery} />;
`);

		expect(output).toBe(`import plantJpg from '../images/plant.jpg';
const gallery = { images: [plantJpg.src] };
export const Page = () => <Gallery images={[plantJpg.src]} {...gallery} />;
`);
		expect(reports).toEqual([]);
	});

	it('finds the default folder of the images in the source folder the config names', () => {
		const config = "export default defineConfig({ srcDir: 'app', processors: [imageProcessorPlugin()] });\n";
		const file = 'app/pages/index.ts';
		const root = createApp({ 'eco.config.ts': config, [file]: "import { plantJpg } from 'ecopages:images';\n" }, [
			'app/public/assets/images/plant.jpg',
		]);

		expect(migrate(root, file).output).toBe("import plantJpg from '../public/assets/images/plant.jpg';\n");
	});

	it.each([
		['read by a computed name', 'export const pick = (name: string) => images[name];'],
		['that is a computed name', 'export const picked = labels[images];'],
	])('leaves and reports a namespace %s', (_case, code) => {
		const source = `import * as images from 'ecopages:images';\n${code}\n`;

		const { output, reports } = migrateSource(source);

		expect(output).toBe(source);
		expect(reports[0]).toBe('line 2: images is left: import each image this needs by its file.');
	});

	it('reports an image that is a computed name', () => {
		const { reports } = migrateSource(
			"import { plantJpg } from 'ecopages:images';\nexport const picked = labels[plantJpg];\n",
		);

		expect(reports).toEqual([expect.stringContaining('line 2: plantJpg is passed on here.')]);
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

	it('leaves a parameter that has the name of an image', () => {
		const { output, reports } = migrateSource(`import { plantJpg } from 'ecopages:images';
export const cover = plantJpg.attributes.src;
export const show = (plantJpg: string) => console.log(plantJpg);
export const url = ({ plantJpg }) => plantJpg.attributes.src;
`);

		expect(output).toBe(`import plantJpg from '../images/plant.jpg';
export const cover = plantJpg.src;
export const show = (plantJpg: string) => console.log(plantJpg);
export const url = ({ plantJpg }) => plantJpg.attributes.src;
`);
		expect(reports).toEqual([
			'line 4: plantJpg is a parameter or variable here, not the import, and is left. If it holds an image, that is now { src, width, height, srcset }.',
		]);
	});

	it.each([
		['the head of a loop', 'for (const plantJpg of items) {\n\tconsole.log(plantJpg.attributes.src);\n}'],
		['a counting loop', 'for (let plantJpg = first; plantJpg; ) console.log(plantJpg.attributes.src);'],
		['a block', '{\n\tconst { plantJpg } = items;\n\tconsole.log(plantJpg.attributes.src);\n}'],
		['a catch clause', 'try {\n\trun();\n} catch (plantJpg) {\n\tconsole.log(plantJpg.attributes.src);\n}'],
		[
			'a switch',
			'switch (1) {\n\tcase 1:\n\t\tconst plantJpg = items;\n\t\tconsole.log(plantJpg.attributes.src);\n}',
		],
		['a namespace', 'namespace Photos {\n\tconst plantJpg = items;\n\tconsole.log(plantJpg.attributes.src);\n}'],
		[
			'an export of a namespace',
			'namespace Photos {\n\texport const plantJpg = items;\n\tconsole.log(plantJpg.attributes.src);\n}',
		],
		[
			'a function',
			'function show() {\n\tif (items) {\n\t\tvar plantJpg = items;\n\t}\n\treturn plantJpg.attributes.src;\n}',
		],
	])('leaves a name that %s of the module declares', (_case, code) => {
		const { output, reports } = migrateSource(
			`import { plantJpg } from 'ecopages:images';\n${code}\nconsole.log(plantJpg.attributes.src);\n`,
		);

		expect(output).toBe(`import plantJpg from '../images/plant.jpg';\n${code}\nconsole.log(plantJpg.src);\n`);
		expect(reports.length).toBe(1);
		expect(reports[0]).toContain('plantJpg is a parameter or variable here');
	});

	it('migrates the import after a block that declares its name, and leaves a key with its name', () => {
		const { output, reports } = migrateSource(`import { plantJpg } from 'ecopages:images';
export function show(items) {
	if (items) {
		const plantJpg = items;
	}
	return { plantJpg: plantJpg.attributes.src };
}
`);

		expect(output).toContain('return { plantJpg: plantJpg.src };');
		expect(reports).toEqual([]);
	});

	it('gives the images of a namespace names beside a parameter with its name', () => {
		const { output, reports } = migrateSource(`import * as images from 'ecopages:images';
export const cover = images.plantJpg;
export const count = (images: string[]) => images.length;
`);

		expect(output).toBe(`import plantJpg from '../images/plant.jpg';
export const cover = plantJpg;
export const count = (images: string[]) => images.length;
`);
		expect(reports.join()).not.toContain('images');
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
		['width={320} height={240}', '{ object-fit: cover }, or drop width or height'],
		['layout="fixed" width={320} height={240}', '{ max-width: none; object-fit: cover }'],
		['staticVariant="sm"', 'staticVariant="sm" is gone'],
	])('says what stands for %s', (props, message) => {
		const { reports } = migrateSource(`${JSX_COMPONENT}
import { plantJpg } from 'ecopages:images';
export const Card = ({ mode }) => <EcoImage {...plantJpg} alt="" ${props} />;
`);

		expect(reports.join('\n')).toContain(message);
	});

	it.each([
		[
			'a prop before another on its line',
			'jsx',
			'<EcoImage\n\t{...plantJpg}\n\t// wide on desktop\n\tlayout="fixed" alt="A plant"\n/>',
			'<EcoImage\n\tsrc={plantJpg}\n\t// wide on desktop\n\talt="A plant"\n/>',
		],
		[
			'the last prop before the end of the element',
			'jsx',
			'<EcoImage\n\t{...plantJpg}\n\talt="" // decorative\n\tlayout="fixed" />',
			'<EcoImage\n\tsrc={plantJpg}\n\talt="" // decorative\n\t/>',
		],
		[
			'two props on lines of their own',
			'jsx',
			'<EcoImage\n\t{...plantJpg}\n\talt="" // decorative\n\tlayout="fixed"\n\tunstyled />',
			'<EcoImage\n\tsrc={plantJpg}\n\talt="" // decorative\n\t/>',
		],
		[
			'props that share a line',
			'jsx',
			'<EcoImage\n\t{...plantJpg}\n\t// wide\n\tlayout="fixed" unstyled aspectRatio="1" alt=""\n/>',
			'<EcoImage\n\tsrc={plantJpg}\n\t// wide\n\talt=""\n/>',
		],
		[
			'properties that share a line',
			'html',
			"EcoImage({\n\t...plantJpg,\n\t// wide\n\tlayout: 'fixed', unstyled: true, alt: 'x',\n})",
			"EcoImage({\n\tsrc: plantJpg,\n\t// wide\n\talt: 'x',\n})",
		],
		[
			'a property before another on its line',
			'html',
			"EcoImage({\n\t...plantJpg,\n\t// wide\n\tlayout: 'fixed', alt: 'x',\n})",
			"EcoImage({\n\tsrc: plantJpg,\n\t// wide\n\talt: 'x',\n})",
		],
		[
			'the last property before the end of the object',
			'html',
			"EcoImage({\n\t...plantJpg,\n\talt: 'x', // text\n\tlayout: 'fixed' })",
			"EcoImage({\n\tsrc: plantJpg,\n\talt: 'x', // text\n\t})",
		],
	])('keeps code out of a line comment when it removes %s', (_case, component, before, after) => {
		const source = (imports: string, use: string) =>
			`import { EcoImage } from '@ecopages/image-processor/component/${component}';\n${imports}\nexport const image = ${use};\n`;

		const { output } = migrateSource(source("import { plantJpg } from 'ecopages:images';", before));

		expect(output).toBe(source("import plantJpg from '../images/plant.jpg';", after));
	});

	it.each([
		[
			'a block comment before the comma',
			"EcoImage({ ...plantJpg, layout: 'fixed' /* why */, alt: 'x' })",
			"EcoImage({ src: plantJpg, /* why */ alt: 'x' })",
		],
		[
			'a line comment and the comma on the next line',
			"EcoImage({\n\t...plantJpg,\n\tlayout: 'fixed' // why\n\t, alt: 'x',\n})",
			"EcoImage({\n\tsrc: plantJpg, // why\n\t alt: 'x',\n})",
		],
		[
			'a comment before the trailing comma of the last property',
			"EcoImage({\n\t...plantJpg,\n\talt: 'x',\n\tlayout: 'fixed' /* why */,\n})",
			"EcoImage({\n\tsrc: plantJpg,\n\talt: 'x',\n\t/* why */\n})",
		],
		[
			'a comment between two properties that are removed',
			"EcoImage({\n\t...plantJpg,\n\tlayout: 'fixed' // why\n\t, unstyled: true, alt: 'x',\n})",
			"EcoImage({\n\tsrc: plantJpg, // why\n\t alt: 'x',\n})",
		],
	])('removes the comma of a property with %s', (_case, before, after) => {
		const source = (imports: string, use: string) =>
			`import { EcoImage } from '@ecopages/image-processor/component/html';\n${imports}\nexport const image = ${use};\n`;

		const { output } = migrateSource(source("import { plantJpg } from 'ecopages:images';", before));

		expect(() => j(output)).not.toThrow();
		expect(output).toBe(source("import plantJpg from '../images/plant.jpg';", after));
	});

	it('leaves the whole of a namespace that reads a name without a file', () => {
		const source = `${JSX_COMPONENT}
import * as images from 'ecopages:images';
export const Card = () => <EcoImage {...images.plantJpg} alt="" />;
export const gone = images.gonePng;
export const lost = images.lostPng;
export const own = () => plantJpg.attributes.src;
`;

		const { output, reports } = migrateSource(source);

		expect(output).toBe(source);
		expect(reports.join('\n')).toContain('gonePng is left');
		expect(reports.join('\n')).toContain('lostPng is left');
	});

	const PAGE = "import { plantJpg } from 'ecopages:images';\n";
	const pages = { 'src/pages/index.ts': PAGE, 'src/other.ts': PAGE };
	const readConfig = (root: string) => readFileSync(path.join(root, 'eco.config.ts'), 'utf-8');

	it.each([
		['a path that does not exist', pages, ['src/nope'], '2 modules import', 'src/other.ts'],
		['one file of two', pages, ['src/pages/index.ts'], '1 module imports', 'src/other.ts'],
		['a subfolder', pages, ['src/pages'], '1 module imports', 'src/other.ts'],
		[
			'a file type left out',
			{ 'src/pages/index.tsx': PAGE, 'src/other.ts': PAGE },
			['--extensions=tsx'],
			'1 module imports',
			'src/other.ts',
		],
		['the config alone', pages, ['eco.config.ts'], '2 modules import', 'src/other.ts'],
		[
			'an image name without a file',
			{ 'src/a.ts': PAGE.replace('plantJpg', 'goneJpg') },
			[],
			'1 module',
			'src/a.ts',
		],
		['a module outside the source folder', { 'seed.ts': PAGE }, [], '1 module imports', 'seed.ts'],
		[
			'more modules than are listed',
			{ 'a.ts': PAGE, 'b.ts': PAGE, 'c.ts': PAGE, 'd.ts': PAGE },
			[],
			'4 modules',
			'and 1 more',
		],
	])(
		'leaves the config while a module still needs it, after %s',
		(_case, files: Record<string, string>, args, count, listed) => {
			const root = createApp(files);

			const run = runCommand(root, ...args);

			expect(run.status, run.stderr).toBe(0);
			expect(readConfig(root)).toBe(CONFIG);
			expect(run.stderr).toContain('The config is left as it was');
			expect(run.stderr).toContain(count);
			expect(run.stderr).toContain(path.normalize(listed));
		},
	);

	it.each([
		['the source folder', pages, ['src']],
		["the app's root", pages, ['.']],
		['a file, the only module', { 'src/a.ts': PAGE }, ['src/a.ts']],
		['a module with another extension', { 'src/a.mts': PAGE }, []],
		['an option whose value is apart from it', pages, ['src', '--ignore-pattern', '**/legacy/**']],
		['the folder of the images apart from its option', pages, ['--images', 'src/images']],
		['extensions that name the modules only', { 'src/a.tsx': PAGE }, ['--extensions=tsx,mdx']],
		[
			'modules that only name ecopages:images',
			{
				'src/a.ts': "// import { plantJpg } from 'ecopages:images';\nexport const note = 'ecopages:images';\n",
				'src/b.mdx': "# Images\n\n```ts\nimport { plantJpg } from 'ecopages:images';\n```\n",
				'node_modules/kit/a.ts': PAGE,
				'dist/a.js': PAGE,
				'.eco/a.ts': PAGE,
			},
			[],
		],
	])('migrates the config after %s', (_case, files: Record<string, string>, args) => {
		const root = createApp(files);

		const run = runCommand(root, ...args);

		expect(run.status, run.stderr).toBe(0);
		expect(readConfig(root)).not.toContain('sourceDir');
		expect(run.stderr).not.toContain('The config is left');
	});

	it.each([
		['an option whose value is apart from it', ['src', '--ignore-pattern', '**/legacy/**'], '**/legacy/**'],
		['the folder of the images apart from its option', ['--images', 'src/images'], 'src/images'],
	])('takes no path from %s', (_case, args, value) => {
		const { passes } = runCommand(createApp(pages), ...args);

		expect(passes[0].paths).toEqual(['src']);
		expect(passes[0].options).toContain(value);
	});

	it('migrates the config in the run that finishes the last module', () => {
		const root = createApp(pages);

		runCommand(root, 'src/pages/index.ts');
		expect(readConfig(root)).toBe(CONFIG);
		const run = runCommand(root, 'src/other.ts');

		expect(run.status, run.stderr).toBe(0);
		expect(readConfig(root)).not.toContain('sourceDir');
	});

	it.each(['--dry', '--dry=true'])('says in a dry run that the config change does not show, with %s', (flag) => {
		const root = createApp(pages);

		const run = runCommand(root, flag);

		expect(run.status, run.stderr).toBe(0);
		expect(run.passes).toHaveLength(1);
		expect(run.passes[0].options).toContain('--dry');
		expect(run.stderr).toContain('it does not show whether the config would change');
		expect(readConfig(root)).toBe(CONFIG);
	});

	it(
		'writes nothing in a dry run from the command line',
		() => {
			const root = createApp(pages);

			const run = runProcess(root, '--dry=true');

			expect(run.status, run.stderr).toBe(0);
			expect(run.stderr).toContain('it does not show whether the config would change');
			expect(readFileSync(path.join(root, 'src/other.ts'), 'utf-8')).toBe(PAGE);
			expect(readConfig(root)).toBe(CONFIG);
		},
		COMMAND_TIMEOUT_MS,
	);

	it('finds a module in a folder named dist inside the source, and behind a symlink, once', () => {
		const root = createApp({ 'src/dist/a.ts': PAGE, 'dist/built.js': PAGE });
		const shared = createApp({ 'b.ts': PAGE });
		rmSync(path.join(shared, 'eco.config.ts'));
		symlinkSync(shared, path.join(root, 'src/shared'));
		symlinkSync(root, path.join(root, 'src/loop'));

		expect(findModulesImportingImages(j, root).importing).toEqual(
			['src/dist/a.ts', 'src/shared/b.ts'].map((file) => path.join(root, file)),
		);
	});

	it('does not count the modules of an app below the root, which has images of its own', () => {
		const root = createApp({ 'src/a.ts': PAGE, 'docs/eco.config.ts': CONFIG, 'docs/src/a.ts': PAGE });

		const run = runCommand(root);

		expect(run.status, run.stderr).toBe(0);
		expect(readConfig(root)).not.toContain('sourceDir');
		expect(run.stderr).not.toContain('The config is left');
	});

	it('skips a symlink to itself, which holds no module', () => {
		const root = createApp({ 'src/a.ts': PAGE });
		symlinkSync('loop', path.join(root, 'loop'));

		const run = runCommand(root);

		expect(run.status, run.stderr).toBe(0);
		expect(readConfig(root)).not.toContain('sourceDir');
	});

	it.for([
		['cannot be listed', 0o000],
		['can be listed but not entered', 0o444],
	] as const)('leaves the config and names a folder that %s', ([, mode], { skip }) => {
		const root = createApp({ 'src/a.ts': PAGE, 'data/b.ts': PAGE });
		const locked = path.join(root, 'data');
		chmodSync(locked, mode);
		try {
			skip(isReadable(path.join(locked, 'b.ts')), 'chmod has no effect here');

			const run = runCommand(root);

			expect(run.status, run.stderr).toBe(0);
			expect(readConfig(root)).toBe(CONFIG);
			expect(run.stderr).toContain('The config is left as it was: data could not be read');
			expect(run.stderr).not.toContain('    at ');
		} finally {
			chmodSync(locked, 0o755);
		}
	});

	it.each([
		['an import', 'a.ts', PAGE, true],
		['a re-export', 'a.ts', "export { plantJpg } from 'ecopages:images';\n", true],
		['a re-export of all', 'a.ts', "export * from 'ecopages:images';\n", true],
		['a dynamic import', 'a.ts', "export const load = () => import('ecopages:images');\n", true],
		['an import in MDX', 'a.mdx', `# Title\n\n${PAGE}\n{plantJpg.src}\n`, true],
		['a module that does not parse', 'a.ts', `${PAGE}export const = ;\n`, true],
		['an import in MDX with a heading right after it', 'a.mdx', `${PAGE}## Heading\n`, true],
		[
			'an import in MDX with a syntax error',
			'a.mdx',
			"import { plantJpg from 'ecopages:images';\n\n# Title\n",
			true,
		],
		['a comment in MDX beside a code block', 'a.mdx', `{/* note */}\n\n\`\`\`ts\n${PAGE}\`\`\`\n`, false],
		['text in braces beside a code block', 'README.md', `Use {your folder}.\n\n\`\`\`ts\n${PAGE}\`\`\`\n`, false],
		['a comment', 'a.ts', `/* ${PAGE} */\n`, false],
	])('tells whether %s needs ecopages:images', (_case, file, source, needs) => {
		const root = createApp({ [file]: source });

		expect(findModulesImportingImages(j, root)).toEqual({
			importing: needs ? [path.join(root, file)] : [],
			unread: [],
		});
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

	describe('in an MDX file', () => {
		const migrateMdx = (source: string, images?: string[]) => migrateSource(source, images, 'src/pages/plant.mdx');

		it('migrates reads in expressions, props and exports', () => {
			const { output, reports } = migrateMdx(`import * as images from 'ecopages:images';
import { Card } from './card';

export const cover = images.plantJpg.attributes.src;

The images are {images.plantJpg.attributes.src} and:

<Card image={images.plantJpg} />
`);

			expect(output).toBe(`import plantJpg from '../images/plant.jpg';
import { Card } from './card';

export const cover = plantJpg.src;

The images are {plantJpg.src} and:

<Card image={plantJpg} />
`);
			expect(reports).toEqual([
				'line 8: plantJpg is passed on here. It is now { src, width, height, srcset }; give it to EcoImage as src.',
			]);
		});

		it('reads an export with a blank line and a template literal', () => {
			const { output } = migrateMdx(
				"import { plantJpg } from 'ecopages:images';\n\nexport function cover() {\n\n\treturn `url(${plantJpg.attributes.src})`;\n}\n",
			);

			expect(output).toContain('return `url(${plantJpg.src})`;');
		});

		it('leaves names in prose and code alone', () => {
			const source =
				"import plantJpg from '../images/plant.jpg';\n\nWe don't use images or `{images.plantJpg}`.\n";

			expect(migrateMdx(source)).toEqual({ output: source, reports: [] });
		});

		it('keeps and reports a namespace that code it cannot read uses', () => {
			const source = `import * as images from 'ecopages:images';\n\n{images.plantJpg.attributes.src}\n\n{images.plantJpg +}\n`;

			const { output, reports } = migrateMdx(source);

			expect(output).toBe(source);
			expect(reports[0]).toBe('line 5: images is left: import each image this needs by its file.');
		});

		it('reports a named image that code it cannot read uses', () => {
			const { reports } = migrateMdx(`import { plantJpg } from 'ecopages:images';\n\n{plantJpg.attributes +}\n`);

			expect(reports[0]).toMatch(/^line 3: plantJpg is passed on here/);
		});

		it('reports the images of a list and of a nested field in front matter', () => {
			const source = '---\ngallery: [plantJpg]\nmore:\n  - plantJpg\nseo:\n  cover: plantJpg\n---\n';

			const { output, reports } = migrateMdx(source);

			expect(output).toBe(source);
			expect(reports.map((report) => report.split(':')[0])).toEqual(['line 2', 'line 4', 'line 6']);
			expect(reports[0]).toContain('plantJpg is left: a collection takes an image from a field of its own');
		});

		it('quotes a front matter path that YAML would read as something else', () => {
			const { output } = migrateMdx("---\ncover: 'plantJpg'\nhero: roseSJpg\n---\n", [
				'src/images/plant.jpg',
				"src/images/rose's.jpg",
			]);

			expect(output).toBe('---\ncover: ../images/plant.jpg\nhero: "../images/rose\'s.jpg"\n---\n');
		});
	});

	it('imports a file whose name has an apostrophe', () => {
		const { output } = migrateSource(`import { roseSJpg } from 'ecopages:images';\n`, ["src/images/rose's.jpg"]);

		expect(output).toBe(`import roseSJpg from '../images/rose\\'s.jpg';\n`);
	});

	it.each([
		['src="/x.png" {...plantJpg}', ' src={plantJpg}', undefined],
		['{...plantJpg} src="/x.png"', ' {...plantJpg} src="/x.png"', 'src comes after the image and replaces it'],
		['{...plantJpg} {...rest}', ' src={plantJpg} {...rest}', 'another spread is left on this EcoImage'],
	])('gives one src for %s', (props, expected, message) => {
		const { output, reports } = migrateSource(`${JSX_COMPONENT}
import { plantJpg } from 'ecopages:images';
export const Card = (rest) => <EcoImage ${props} alt="" />;
`);

		expect(output).toContain(`<EcoImage${expected} alt="" />`);
		expect(reports.length).toBe(message === undefined ? 0 : 1);
		if (message !== undefined) expect(reports[0]).toContain(message);
	});

	it('reports the options that have no place in the new ones', () => {
		const config = CONFIG.replace('options: {', "options: { outputDir: 'dist/img', acceptedFormats: ['png'],");

		const { reports } = migrate(createApp({ 'eco.config.ts': config }), 'eco.config.ts');

		expect(reports).toEqual([
			expect.stringContaining('outputDir is gone'),
			expect.stringContaining('acceptedFormats is gone'),
		]);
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

	/** The config with `before` above the default export and `options` beside `sourceDir`, or in its place. */
	const configWith = (before: string, options: string, sourceDir = "'src/images'") =>
		CONFIG.replace('export default', `${before}\n\nexport default`).replace(
			"sourceDir: path.resolve(import.meta.dirname, 'src/images') }",
			`sourceDir: ${sourceDir}${options} }`,
		);

	it.each([
		['the constant an option reads', "export const imagesDir = 'src/images';", '', 'imagesDir'],
		['a constant named like an option', "export const format = 'long';", ", format: 'webp'", "'src/images'"],
	])('migrates a config and leaves alone an export of %s', (_name, before, options, sourceDir) => {
		const config = configWith(before, options, sourceDir);

		const { output } = migrate(createApp({ 'eco.config.ts': config }), 'eco.config.ts');

		expect(output).toContain('processors: [imageProcessorPlugin()]');
		expect(output).toContain(before);
	});

	it.each([
		['const quality = registerQuality();', ', quality: 80'],
		["import width from './setup-width.ts';", ', sizes: [{ width: 320 }]'],
	])('keeps %s, whose name only matches a key of the options', (before, options) => {
		const { output, reports } = migrate(
			createApp({ 'eco.config.ts': configWith(before, options) }),
			'eco.config.ts',
		);

		expect(output).not.toContain('sourceDir');
		expect(output).toContain(before);
		expect(reports).toEqual([]);
	});

	it.each(['createImagesDir()', 'new Folders().images', 'registry.join()'])(
		'keeps and reports a constant only the old options read, made with %s',
		(initializer) => {
			const config = configWith(`const imagesDir = ${initializer};`, '', 'imagesDir');

			const { output, reports } = migrate(createApp({ 'eco.config.ts': config }), 'eco.config.ts');

			expect(output).toContain(`const imagesDir = ${initializer};`);
			expect(reports).toEqual([
				'imagesDir was only read by the old options and is left, since its value runs code: remove it if nothing needs that.',
			]);
		},
	);

	it.each([
		["import { join } from 'node:path';", "join(process.cwd(), 'src/images')"],
		["import { fileURLToPath } from 'node:url';", "fileURLToPath(new URL('src/images', import.meta.url))"],
	])('removes a constant only the old options read, made with path helpers after %s', (imported, initializer) => {
		const config = configWith(`${imported}\nconst imagesDir = ${initializer};`, '', 'imagesDir');

		const { output, reports } = migrate(createApp({ 'eco.config.ts': config }), 'eco.config.ts');

		expect(output).not.toContain('imagesDir');
		expect(reports).toEqual([]);
	});

	it.each(['export { plantJpg };', 'export { plantJpg as cover };', 'export default plantJpg;'])(
		'reports an image the module hands on with %s',
		(statement) => {
			const { output, reports } = migrateSource(`import { plantJpg } from 'ecopages:images';\n${statement}\n`);

			expect(output).toBe(`import plantJpg from '../images/plant.jpg';\n${statement}\n`);
			expect(reports).toEqual([
				'line 2: plantJpg is passed on here. It is now { src, width, height, srcset }; give it to EcoImage as src.',
			]);
		},
	);

	it(
		'exits with an error and leaves the config when a file cannot be transformed',
		() => {
			const root = createApp({
				'src/pages/broken.tsx': "import { plantJpg } from 'ecopages:images';\nconst = ;\n",
			});

			const run = runProcess(root);

			expect(run.status, run.stdout).toBe(1);
			expect(readConfig(root)).toBe(CONFIG);
			expect(run.stderr).toContain('since a file could not be transformed');
		},
		COMMAND_TIMEOUT_MS,
	);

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
			'src/pages/index.tsx': `${JSX_COMPONENT}\nimport { plantJpg } from 'ecopages:images';\nexport const Card = () => <EcoImage {...plantJpg} alt="" width={320} height={240} />;\n`,
		});
		for (const file of ['src/pages/index.tsx', 'eco.config.ts']) {
			const { output } = migrate(root, file);
			writeFileSync(path.join(root, file), output);

			expect(migrate(root, file)).toEqual({ output, reports: [] });
		}
	});

	it('migrates a config that makes the plugin with its class, and the images it names', () => {
		const config = `import path from 'node:path';
import { defineConfig } from '@ecopages/core/config';
import { ImageProcessorPlugin } from '@ecopages/image-processor';

const imageProcessor = new ImageProcessorPlugin({
	type: 'image',
	options: {
		sourceDir: path.resolve(process.cwd(), 'src/images'),
		quality: 70,
		format: 'webp',
		sizes: [
			{ width: 320, label: 'sm' },
			{ width: 768, label: 'md' },
		],
	},
});

export default defineConfig({ processors: [imageProcessor] });
`;
		const page = 'src/pages/index.ts';
		const root = createApp({
			'eco.config.ts': config,
			[page]: "import { plantJpg } from 'ecopages:images';\nconsole.log(plantJpg.attributes.src);\n",
		});

		expect(migrate(root, page, { phase: 'modules' }).output).toContain('../images/plant.jpg');
		const { output, reports } = migrate(root, 'eco.config.ts', { phase: 'config' });

		expect(output).toBe(`import { defineConfig } from '@ecopages/core/config';
import { ImageProcessorPlugin } from '@ecopages/image-processor';

const imageProcessor = new ImageProcessorPlugin({ widths: [320, 768], quality: 70 });

export default defineConfig({ processors: [imageProcessor] });
`);
		expect(reports).toEqual([
			'line 6: type is gone from imageProcessorPlugin(), which takes { widths, quality, format }.',
		]);
	});

	it('reports each key beside the options that it drops from imageProcessorPlugin()', () => {
		const config = CONFIG.replace(
			'export default',
			"import { syncCdn } from './sync-cdn.ts';\n\nexport default",
		).replace("'src/images') } })", "'src/images') }, watch: { onChanges: syncCdn }, ...shared, name: 'img' })");

		const { output, reports } = migrate(createApp({ 'eco.config.ts': config }), 'eco.config.ts');

		expect(output).toContain('processors: [imageProcessorPlugin()]');
		expect(reports).toEqual([
			'line 8: watch is gone from imageProcessorPlugin(), which takes { widths, quality, format }.',
			'line 8: ...shared is gone from imageProcessorPlugin(), which takes { widths, quality, format }.',
			'line 8: name is gone from imageProcessorPlugin(), which takes { widths, quality, format }.',
		]);
	});

	it.each([
		"import { imageAttributes, type ImageAttributes } from '@ecopages/image-processor/attributes';",
		"import '@ecopages/image-processor';\ntype ImageSize = [number, number];",
		"import { imageProcessorPlugin } from '@ecopages/image-processor';\nimport type { ImageMap } from './image-map.ts';",
		"export * as images from '@ecopages/image-processor';",
		"export images from '@ecopages/image-processor';",
	])('reports no type as gone for %s', (imports) => {
		expect(migrateSource(`${imports}\n`).reports).toEqual([]);
	});

	it.each([
		"import type { ImageSize } from '@ecopages/image-processor';",
		"import { type ImageAttributes as Attributes } from '@ecopages/image-processor';",
		"export type { ImageMap } from '@ecopages/image-processor';",
		"import type * as images from '@ecopages/image-processor';\ntype Variant = images.ImageVariant;",
		"type Config = import('@ecopages/image-processor').ImageProcessorConfig;",
		"import type { Anything } from '@ecopages/image-processor/types';",
		"export * as types from '@ecopages/image-processor/types';",
		'/// <reference types="@ecopages/image-processor/types" />',
	])('reports the types that are gone for %s', (imports) => {
		const line = imports.split('\n').length;

		expect(migrateSource(`${imports}\n`).reports).toEqual([
			`line ${line}: these types are gone; an imported image is an ImageSource of @ecopages/image-processor.`,
		]);
	});

	it.each([
		['one constant', "const imagesDir = 'src/images';", 'imagesDir'],
		[
			'two constants in a row',
			"const imagesDir = 'src/images';\nconst outDir = 'dist';",
			'imagesDir, outputDir: outDir',
		],
	])('takes only the blank line that goes with %s it removes', (_name, constants, sourceDir) => {
		const banner = 'export const banner = `a\n\n\nb`;';
		const config = CONFIG.replace("import path from 'node:path';\n", '')
			.replace('export default', `${constants}\n\n${banner}\n\n\nexport default`)
			.replace("path.resolve(import.meta.dirname, 'src/images')", sourceDir);

		const { output } = migrate(createApp({ 'eco.config.ts': config }), 'eco.config.ts');

		expect(output).toBe(`import { defineConfig } from '@ecopages/core/config';
import { imageProcessorPlugin } from '@ecopages/image-processor';

${banner}


export default defineConfig({
	processors: [imageProcessorPlugin()],
});
`);
	});
});
