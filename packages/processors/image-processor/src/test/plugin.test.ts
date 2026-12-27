import fs from 'node:fs';
import os from 'node:os';
import { crc32 } from 'node:zlib';
import { finalizeEcoPagesConfig } from '@ecopages/core/config';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ImageSource } from '../attributes.ts';
import * as encoder from '../image-encoder.ts';
import { imageProcessorPlugin, type ImageProcessorOptions, type ImageProcessorPlugin } from '../plugin.ts';

vi.mock('../image-encoder.ts', { spy: true });

describe('imageProcessorPlugin', () => {
	let rootDir: string;
	let photo: string;

	const outputDir = () => path.join(rootDir, 'dist/client/assets/images');
	const cacheDir = () => path.join(rootDir, '.eco/cache/ecopages-image-processor');
	const outputs = () => fs.readdirSync(outputDir()).filter((name) => !name.startsWith('.'));

	const makeCachedFilesOld = () => {
		const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
		for (const name of fs.readdirSync(path.join(cacheDir(), 'files'))) {
			fs.utimesSync(path.join(cacheDir(), 'files', name), yesterday, yesterday);
		}
	};

	const readOutput = ({ src }: ImageSource) => fs.readFileSync(path.join(outputDir(), path.basename(src)));

	const createPhoto = (file: string, width = 1200, height = 800, background = '#336699') => {
		const target = path.join(rootDir, file);
		fs.mkdirSync(path.dirname(target), { recursive: true });
		return sharp({ create: { width, height, channels: 3, background } })
			.toFormat(path.extname(file).toLowerCase() === '.jpg' ? 'jpeg' : 'png')
			.toFile(target)
			.then(() => target);
	};

	const createPlugin = async (options?: ImageProcessorOptions, basePath = ''): Promise<ImageProcessorPlugin> => {
		const plugin = imageProcessorPlugin(options);
		plugin.setContext(await finalizeEcoPagesConfig({ rootDir, basePath, processors: [plugin] }));
		return plugin;
	};

	beforeEach(async () => {
		vi.mocked(encoder.encodeImage).mockClear();
		rootDir = path.fromNative(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'image-processor-'))));
		photo = await createPhoto('src/plant.jpg');
	});

	afterEach(() => {
		fs.rmSync(rootDir, { recursive: true, force: true });
	});

	it('encodes an image at each width below its own, and at its own', async () => {
		const image = await (await createPlugin()).loadAsset(photo);

		expect(image).toMatchObject({ width: 1200, height: 800 });
		expect(image.srcset?.split(', ').map((candidate) => candidate.split(' ')[1])).toEqual([
			'320w',
			'640w',
			'960w',
			'1200w',
		]);
		expect(image.srcset).toContain(`${image.src} 1200w`);
		expect(outputs()).toHaveLength(4);
		expect(await sharp(readOutput(image)).metadata()).toMatchObject({ format: 'webp', width: 1200, height: 800 });
	});

	it('never encodes an image above the largest configured width', async () => {
		const image = await (await createPlugin({ widths: [600, 300] })).loadAsset(photo);

		expect(image).toMatchObject({ width: 600, height: 400 });
		expect(outputs()).toHaveLength(2);
	});

	it('gives an image smaller than every width one file and no srcset', async () => {
		const image = await (await createPlugin()).loadAsset(await createPhoto('src/icon.png', 64, 32));

		expect(image).toEqual({ src: expect.stringMatching(/^\/assets\/images\/\w+\.webp$/), width: 64, height: 32 });
	});

	it('serves images under the base path', async () => {
		const image = await (await createPlugin({}, '/docs')).loadAsset(photo);

		expect(image.src).toMatch(/^\/docs\/assets\/images\//);
		expect(image.srcset).toContain(', /docs/assets/images/');
	});

	it('gives a turned photo the size it is shown at', async () => {
		const turned = path.join(rootDir, 'src/turned.jpg');
		await sharp(fs.readFileSync(photo)).withMetadata({ orientation: 6 }).toFile(turned);

		const image = await (await createPlugin({ widths: [2000] })).loadAsset(turned);

		expect(image).toMatchObject({ width: 800, height: 1200 });
	});

	it('shares one encode between the builds that import an image at once', async () => {
		const plugin = await createPlugin();

		const [server, browser] = await Promise.all([plugin.loadAsset(photo), plugin.loadAsset(photo)]);

		expect(server).toEqual(browser);
		expect(encoder.encodeImage).toHaveBeenCalledOnce();
	});

	it('takes the files of the last build when the output was emptied', async () => {
		const first = await (await createPlugin()).loadAsset(photo);
		fs.rmSync(path.join(rootDir, 'dist'), { recursive: true });

		const second = await (await createPlugin()).loadAsset(photo);

		expect(second).toEqual(first);
		expect(outputs()).toHaveLength(4);
		expect(encoder.encodeImage).toHaveBeenCalledOnce();
	});

	it.each([
		['the image changed', async () => void (await createPhoto('src/plant.jpg', 1200, 800, '#aa0000')), {}],
		['the quality changed', async () => {}, { quality: 40 }],
		['the format changed', async () => {}, { format: 'jpeg' as const }],
		[
			'a cached file is gone',
			async () => {
				const files = path.join(cacheDir(), 'files');
				fs.rmSync(path.join(files, fs.readdirSync(files)[0]!));
			},
			{},
		],
	])('encodes again when %s', async (_case, change, options) => {
		await (await createPlugin()).loadAsset(photo);
		await change();

		await (await createPlugin(options)).loadAsset(photo);

		expect(encoder.encodeImage).toHaveBeenCalledTimes(2);
	});

	it('names in the entry the image it encoded, which can change while it waits', async () => {
		const old = fs.readFileSync(photo);
		vi.mocked(encoder.encodeImage).mockImplementationOnce(async (file, options) => {
			await createPhoto('src/plant.jpg', 1200, 800, '#aa0000');
			const { encodeImage } = await vi.importActual<typeof encoder>('../image-encoder.ts');
			return encodeImage(file, options);
		});
		const changed = await (await createPlugin()).loadAsset(photo);
		fs.writeFileSync(photo, old);

		expect(await (await createPlugin()).loadAsset(photo)).not.toEqual(changed);
	});

	it('keeps the entry of an image it names by an absolute path, as one on another Windows drive', async () => {
		const plugin = await createPlugin();
		await plugin.loadAsset(photo);
		const entry = path.join(
			cacheDir(),
			fs.readdirSync(cacheDir()).find((name) => name.endsWith('.json'))!,
		);
		fs.writeFileSync(entry, JSON.stringify({ ...JSON.parse(fs.readFileSync(entry, 'utf-8')), source: photo }));

		await plugin.setup();

		expect(fs.existsSync(entry)).toBe(true);
	});

	it('drops the cached files of images that are gone when it is set up', async () => {
		const plugin = await createPlugin();
		await plugin.loadAsset(photo);
		await plugin.loadAsset(await createPhoto('src/icon.png', 64, 32));
		fs.rmSync(photo);
		makeCachedFilesOld();

		await plugin.setup();

		expect(fs.readdirSync(path.join(cacheDir(), 'files'))).toHaveLength(1);
		expect(fs.readdirSync(cacheDir()).filter((name) => name.endsWith('.json'))).toHaveLength(1);
	});

	it('keeps the files another build wrote before their entry', async () => {
		const plugin = await createPlugin();
		await plugin.loadAsset(photo);
		for (const name of fs.readdirSync(cacheDir()).filter((entry) => entry.endsWith('.json'))) {
			fs.rmSync(path.join(cacheDir(), name));
		}

		await plugin.setup();
		expect(fs.readdirSync(path.join(cacheDir(), 'files'))).toHaveLength(4);

		makeCachedFilesOld();
		await plugin.setup();
		expect(fs.readdirSync(path.join(cacheDir(), 'files'))).toEqual([]);
	});

	it('encodes nothing until a module imports an image', async () => {
		await (await createPlugin()).setup();

		expect(encoder.encodeImage).not.toHaveBeenCalled();
		expect(fs.existsSync(outputDir())).toBe(false);
	});

	it('fails on a file that is not an image, and loads it once it is repaired', async () => {
		const plugin = await createPlugin();
		fs.writeFileSync(photo, 'not an image');

		await expect(plugin.loadAsset(photo)).rejects.toThrow(/unsupported image format/);

		await createPhoto('src/plant.jpg');
		expect(await plugin.loadAsset(photo)).toMatchObject({ width: 1200 });
	});

	it('keeps an animation as webp and refuses it in another format', async () => {
		const frames = await Promise.all(
			['#ff0000', '#0000ff'].map((background) =>
				sharp({ create: { width: 40, height: 20, channels: 3, background } })
					.png()
					.toBuffer(),
			),
		);
		const animation = path.join(rootDir, 'src/loop.gif');
		await sharp(frames, { join: { animated: true } })
			.gif()
			.toFile(animation);

		const image = await (await createPlugin()).loadAsset(animation);

		expect(image).toMatchObject({ width: 40, height: 20 });
		const encoded = await sharp(readOutput(image)).metadata();
		expect(encoded.pages).toBe(2);
		await expect((await createPlugin({ format: 'avif' })).loadAsset(animation)).rejects.toThrow('it is animated');
	});

	it('refuses an animated PNG, and takes one with a single frame', async () => {
		const still = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#336699' } })
			.png()
			.toBuffer();
		const afterHeader = still.indexOf('IHDR') + 4 + 13 + 4;
		const withFrames = (count: number) => {
			const chunk = Buffer.alloc(20);
			chunk.writeUInt32BE(8, 0);
			chunk.write('acTL', 4, 'latin1');
			chunk.writeUInt32BE(count, 8);
			chunk.writeUInt32BE(crc32(chunk.subarray(4, 16)), 16);
			return Buffer.concat([still.subarray(0, afterHeader), chunk, still.subarray(afterHeader)]);
		};
		const animated = path.join(rootDir, 'src/loop.png');
		fs.writeFileSync(animated, withFrames(2));

		await expect((await createPlugin()).loadAsset(animated)).rejects.toThrow('it is an animated PNG');

		fs.writeFileSync(animated, withFrames(1));
		expect(await (await createPlugin()).loadAsset(animated)).toMatchObject({ width: 8 });
	});

	it('puts a transparent image on white in a format without transparency', async () => {
		const clear = path.join(rootDir, 'src/clear.png');
		await sharp({ create: { width: 8, height: 8, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
			.png()
			.toFile(clear);

		const image = await (await createPlugin({ format: 'jpeg' })).loadAsset(clear);

		const pixels = await sharp(readOutput(image)).raw().toBuffer();
		expect(pixels[0]).toBeGreaterThan(250);
	});

	it('types the extensions it loads, in both cases', async () => {
		const { fileTypes } = (await createPlugin()).appTypes();

		expect(Object.keys(fileTypes ?? {})).toEqual(expect.arrayContaining(['.jpg', '.JPG', '.png', '.avif']));
	});

	it.each([
		['widths', []],
		['widths', [0]],
		['widths', [320.5]],
		['widths', 640],
		['quality', 0],
		['quality', 101],
		['format', 'gif'],
	])('refuses %s: %j when the config is read', (name, value) => {
		expect(() => imageProcessorPlugin({ [name]: value })).toThrow(
			`The option "${name}" is ${JSON.stringify(value)}`,
		);
	});

	it('takes the default of an option that is undefined', async () => {
		const options = { widths: undefined, quality: undefined, format: undefined };

		const image = await (await createPlugin(options)).loadAsset(photo);

		expect(image.src).toMatch(/\.webp$/);
		expect(image.srcset).toContain('640w');
	});

	it('names an option it does not take', () => {
		expect(() => imageProcessorPlugin({ options: { sourceDir: 'src/images' } } as ImageProcessorOptions)).toThrow(
			'Unknown option "options". imageProcessorPlugin() takes widths, quality and format.',
		);
	});

	it('writes each cached file through a temporary file of its own', async () => {
		const write = vi.spyOn(fileSystem, 'write');
		const temporaries = async () => {
			write.mockClear();
			await (await createPlugin()).loadAsset(photo);
			return write.mock.calls.map(([target]) => target).filter((target) => target.endsWith('.tmp'));
		};

		const first = await temporaries();
		fs.rmSync(cacheDir(), { recursive: true });
		const second = await temporaries();

		expect(first.length).toBeGreaterThan(1);
		expect(new Set([...first, ...second]).size).toBe(first.length + second.length);
		write.mockRestore();
	});
});
