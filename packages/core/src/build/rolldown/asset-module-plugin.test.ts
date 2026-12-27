import fs from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { finalizeEcoPagesConfig } from '../../config/assembly/finalize-config.ts';
import { DevModuleAccess } from '../../dev/transform-server/dev-module-access.ts';
import { DevTransformBundler, ModuleCompileError } from '../../dev/transform-server/dev-transform-bundler.ts';
import { DevTransformVendorRegistry } from '../../dev/transform-server/dev-transform-vendor-registry.ts';
import { Processor, type ProcessorAssetCapability } from '../../plugins/processor.ts';
import { requireBuildRuntime } from '../../utils/app-runtime.ts';
import type { BuildResult } from '../contracts/build-contracts.ts';
import type { EcoBuildPlugin } from '../contracts/build-types.ts';
import { createBrowserBuildRequest, createServerBuildRequest } from '../runtime/build-request-policy.ts';

class PhotoProcessor extends Processor {
	readonly load = vi.fn(async (file: string) => {
		const text = fs.readFileSync(file, 'utf8');
		if (text === 'corrupt') throw new Error('not a photo');
		return { src: `/photos/${text}` };
	});

	constructor(name = 'photos', matching: Omit<ProcessorAssetCapability, 'kind'> = { extensions: ['*.{jpg,png}'] }) {
		super({ name, capabilities: [{ kind: 'image', ...matching }] });
	}

	async setup(): Promise<void> {}

	override loadAsset(file: string) {
		return this.load(file);
	}
}

describe('importing an asset file', () => {
	let root: string;
	let importer: string;
	let photo: string;

	const write = (file: string, text: string) => {
		const target = path.join(root, file);
		fs.mkdirSync(path.dirname(target), { recursive: true });
		fs.writeFileSync(target, text);
		return target;
	};

	const configure = (processors: Processor[] = [new PhotoProcessor()]) =>
		finalizeEcoPagesConfig({ rootDir: root, integrations: [], processors });

	const build = async (
		environment: 'server' | 'browser',
		options: { processors?: Processor[]; plugins?: EcoBuildPlugin[] } = {},
	): Promise<BuildResult> => {
		const config = await configure(options.processors);
		const createRequest = environment === 'server' ? createServerBuildRequest : createBrowserBuildRequest;
		return requireBuildRuntime(config).buildAdapter.build(
			createRequest(config, {
				entrypoints: { entry: importer },
				root,
				outdir: path.join(root, 'out'),
				writeToDisk: false,
				plugins: options.plugins,
			}),
		);
	};

	const messagesOf = (result: BuildResult) =>
		result.success ? [] : result.logs.map((log) => log.message.replaceAll('\\', '/'));

	beforeEach(() => {
		root = path.fromNative(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'asset-import-'))));
		write('package.json', JSON.stringify({ type: 'module' }));
		write('tsconfig.json', JSON.stringify({ compilerOptions: { paths: { '@/*': ['./src/*'] } } }));
		photo = write('src/plant.jpg', 'plant');
		importer = write('src/card.ts', "import plant from './plant.jpg';\nconsole.log(plant);\n");
	});

	afterEach(() => {
		fs.rmSync(root, { recursive: true, force: true });
	});

	it.each(['server', 'browser'] as const)('gives a %s build the value its Processor returns', async (environment) => {
		const result = await build(environment);

		expect(messagesOf(result)).toEqual([]);
		if (!result.success) return;
		expect(result.outputs.map((output) => String(output.content)).join('\n')).toContain('/photos/plant');
		expect(Object.values(result.dependencyGraph.entrypoints).flat()).toContain(photo);
	});

	it.each([
		['a tsconfig alias', "import plant from '@/plant.jpg';\nconsole.log(plant);\n"],
		['an extension in capitals', "import plant from './LOUD.JPG';\nconsole.log(plant);\n"],
	])('loads a file imported with %s', async (_case, code) => {
		write('src/LOUD.JPG', 'loud');
		fs.writeFileSync(importer, code);

		const result = await build('server');

		expect(messagesOf(result)).toEqual([]);
	});

	it.each(['server', 'browser'] as const)(
		'names the file and its importer when a %s build cannot load it',
		async (environment) => {
			fs.writeFileSync(photo, 'corrupt');

			const messages = messagesOf(await build(environment)).join('\n');

			expect(messages).toContain('Cannot load src/plant.jpg, imported by src/card.ts: not a photo');
		},
	);

	it('names the importer of a file that does not exist, and watches for the file', async () => {
		fs.rmSync(photo);

		const result = await build('server');

		expect(messagesOf(result).join('\n')).toContain('Cannot find "./plant.jpg", imported by src/card.ts.');
		expect(result.success ? [] : result.watchFiles).toContain(photo);
	});

	it.each(['server', 'browser'] as const)(
		'names the Processor to add when no Processor loads an image in a %s build',
		async (environment) => {
			const messages = messagesOf(await build(environment, { processors: [] })).join('\n');

			expect(messages).toContain('Cannot load src/plant.jpg, imported by src/card.ts: No Processor');
			expect(messages).toContain('imageProcessorPlugin()');
		},
	);

	it('says what to do with an SVG, which the image Processor does not load', async () => {
		write('src/logo.svg', '<svg xmlns="http://www.w3.org/2000/svg" />');
		fs.writeFileSync(importer, "import logo from './logo.svg';\nconsole.log(logo);\n");

		const messages = messagesOf(await build('server')).join('\n');

		expect(messages).toContain(
			'Cannot load src/logo.svg, imported by src/card.ts: No Processor of this app loads SVG',
		);
		expect(messages).not.toContain('imageProcessorPlugin()');
	});

	it('gives the reason of a plugin that fails to resolve an image', async () => {
		const plugin: EcoBuildPlugin = {
			name: 'names-images',
			setup(setup) {
				setup.onResolve({ filter: /\.jpg$/ }, () => {
					throw new Error('posts/first.mdx names an image that does not exist');
				});
			},
		};

		const messages = messagesOf(await build('server', { plugins: [plugin] })).join('\n');

		expect(messages).toContain('posts/first.mdx names an image that does not exist');
	});

	it('leaves an image to a plugin of the app that loads it', async () => {
		const plugin: EcoBuildPlugin = {
			name: 'own-images',
			setup(setup) {
				setup.onLoad({ filter: /\.jpg$/ }, () => ({ contents: 'export default "own";', loader: 'js' }));
			},
		};

		expect(messagesOf(await build('server', { processors: [], plugins: [plugin] }))).toEqual([]);
	});

	it('refuses a file that two Processors load', async () => {
		const [message] = messagesOf(
			await build('server', { processors: [new PhotoProcessor(), new PhotoProcessor('other')] }),
		);

		expect(message).toContain('src/plant.jpg, imported by src/card.ts: Only one Processor may load a file');
		expect(message).toContain('"photos" and "other"');
	});

	it.each([
		['names no extension', {}],
		['takes every extension', { extensions: ['*'] }],
	] as const)('loads an image for a capability that %s', async (_case, matching) => {
		const processor = new PhotoProcessor('photos', matching as Omit<ProcessorAssetCapability, 'kind'>);

		expect(messagesOf(await build('server', { processors: [processor] }))).toEqual([]);
		expect(processor.load).toHaveBeenCalledWith(photo);
	});

	it.each([[{}], [{ extensions: ['*'] }], [{ extensions: ['*'], filter: /plant/ }]] as const)(
		'takes no file outside the common image formats for a capability of %o',
		async (matching) => {
			const heic = new PhotoProcessor('heic', { extensions: ['.heic'] });
			const photos = new PhotoProcessor('photos', matching as Omit<ProcessorAssetCapability, 'kind'>);
			const file = write('src/plant.heic', 'heic');
			fs.writeFileSync(importer, "import plant from './plant.heic';\nconsole.log(plant);\n");

			expect(messagesOf(await build('server', { processors: [photos, heic] }))).toEqual([]);
			expect(heic.load).toHaveBeenCalledWith(file);
			expect(photos.load).not.toHaveBeenCalled();
		},
	);

	it('loads the extensions a capability names beside *', async () => {
		const photos = new PhotoProcessor('photos', { extensions: ['*', '.heic'] });
		const file = write('src/plant.heic', 'heic');
		fs.writeFileSync(importer, "import plant from './plant.heic';\nimport './plant.jpg';\nconsole.log(plant);\n");

		expect(messagesOf(await build('server', { processors: [photos] }))).toEqual([]);
		expect(photos.load).toHaveBeenCalledWith(file);
		expect(photos.load).toHaveBeenCalledWith(photo);
	});

	it('leaves a file the filter does not take to the build, as JSON beside animations in JSON', async () => {
		const animations = new PhotoProcessor('animations', { extensions: ['.json'], filter: /animations\// });
		write('src/names.json', '{"plant":"Fern"}');
		fs.writeFileSync(importer, "import names from './names.json';\nconsole.log(names.plant);\n");

		expect(messagesOf(await build('server', { processors: [animations] }))).toEqual([]);
		expect(animations.load).not.toHaveBeenCalled();
	});

	it('gives each file to the Processor whose filter takes it, and an image no filter takes to none', async () => {
		const plants = new PhotoProcessor('plants', { extensions: ['.jpg'], filter: /plant/ });
		const createAnimals = () => new PhotoProcessor('animals', { extensions: ['.jpg'], filter: /animal/ });
		const animals = createAnimals();

		expect(messagesOf(await build('server', { processors: [plants, animals] }))).toEqual([]);
		expect(plants.load).toHaveBeenCalledWith(photo);
		expect(animals.load).not.toHaveBeenCalled();
		expect(messagesOf(await build('server', { processors: [createAnimals()] })).join()).toContain(
			'No Processor of this app loads it.',
		);
	});

	describe('in the development transform', () => {
		const compile = async (processors?: Processor[]) => {
			const appConfig = await configure(processors);
			const access = new DevModuleAccess({ srcDir: appConfig.absolutePaths.srcDir, workspaceRoot: root });
			const bundler = new DevTransformBundler({
				appConfig,
				access,
				contributors: [],
				vendorRegistry: new DevTransformVendorRegistry({ appConfig }),
			});
			return bundler.compileModule(access.authorize(importer)!);
		};

		it.each(["'./plant.jpg'", "'@/plant.jpg'"])(
			'inlines the value of %s and lists the file as an input',
			async (specifier) => {
				fs.writeFileSync(importer, `import plant from ${specifier};\nconsole.log(plant);\n`);

				const compiled = await compile();

				expect(compiled.code).toContain('/photos/plant');
				expect(compiled.code).not.toContain('import ');
				expect(compiled.inputs).toContain(photo);
			},
		);

		it('inlines the value of an asset whose extension has two dots', async () => {
			write('src/car.model.glb', 'model');
			fs.writeFileSync(importer, "import car from './car.model.glb';\nconsole.log(car);\n");

			const compiled = await compile([new PhotoProcessor('models', { extensions: ['*.model.glb'] })]);

			expect(compiled.code).toContain('/photos/model');
			expect(compiled.code).not.toContain('import ');
		});

		it.each([
			['a file that fails to load', () => fs.writeFileSync(photo, 'corrupt')],
			['a file that does not exist', () => fs.rmSync(photo)],
		])('lists %s as an input of the failed compile', async (_case, breakPhoto) => {
			breakPhoto();

			const error = await compile().catch((reason: unknown) => reason);

			expect(error).toBeInstanceOf(ModuleCompileError);
			expect((error as ModuleCompileError).inputs).toContain(photo);
		});

		it('names the Processor to add when none loads the image', async () => {
			await expect(compile([])).rejects.toThrow('imageProcessorPlugin()');
		});
	});
});
