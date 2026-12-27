import fs from 'node:fs';
import os from 'node:os';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import sharp from 'sharp';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { encodeImage, MAX_CONCURRENT_IMAGES } from '../image-encoder.ts';

let photo: string;

beforeEach(async () => {
	photo = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'image-encoder-')), 'photo.jpg');
	await sharp({ create: { width: 800, height: 600, channels: 3, background: '#336699' } }).toFile(photo);
});

afterEach(() => {
	vi.restoreAllMocks();
	fs.rmSync(path.dirname(photo), { recursive: true, force: true });
});

it('reads no image before another one is done, past the limit', async () => {
	const read = vi.spyOn(fileSystem, 'readFileAsBuffer');
	const encodes = Array.from({ length: 12 }, () =>
		encodeImage(photo, { widths: [400, 800], quality: 80, format: 'webp' }),
	);

	await Promise.race(encodes);
	const readForFirst = read.mock.calls.length;
	const images = await Promise.all(encodes);

	expect(readForFirst).toBeGreaterThan(0);
	expect(readForFirst).toBeLessThanOrEqual(MAX_CONCURRENT_IMAGES + 1);
	expect(images.map(({ files }) => files.map(({ width }) => width))).toEqual(Array(12).fill([400, 800]));
});

it('gives every width the pixels and the shape of the image, turned as its EXIF orientation says', async () => {
	const red = sharp({ create: { width: 400, height: 600, channels: 3, background: '#cc0000' } });
	const input = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#336699' } })
		.composite([{ input: await red.png().toBuffer(), left: 0, top: 0 }])
		.withMetadata({ orientation: 6 })
		.png()
		.toBuffer();
	const file = path.join(path.dirname(photo), 'turned.png');
	fs.writeFileSync(file, input);

	const { files } = await encodeImage(file, { widths: [150, 300, 600], quality: 80, format: 'png' });

	expect(files.map(({ width, height }) => [width, height])).toEqual([
		[150, 200],
		[300, 400],
		[600, 800],
	]);
	for (const { bytes, width, height } of files) {
		const { data, info } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true });
		const pixel = (y: number) => [...data.subarray((y * width + 5) * info.channels).subarray(0, 3)];
		expect(pixel(5)).toEqual([204, 0, 0]);
		expect(pixel(height - 5)).toEqual([51, 102, 153]);
	}
});

it('keeps every colour of an image it writes as png', async () => {
	const [width, height] = [64, 32];
	const pixels = Buffer.from(
		Array.from({ length: width * height }, (_, index) => [index & 255, (index >> 8) * 30, 90]).flat(),
	);
	const file = path.join(path.dirname(photo), 'gradient.png');
	await sharp(pixels, { raw: { width, height, channels: 3 } })
		.png()
		.toFile(file);

	const {
		files: [encoded],
	} = await encodeImage(file, { widths: [width], quality: 80, format: 'png' });

	expect(await sharp(encoded!.bytes).raw().toBuffer()).toEqual(pixels);
});

it('keeps the colour of partly clear pixels in every width', async () => {
	const file = path.join(path.dirname(photo), 'glow.png');
	const background = { r: 100, g: 100, b: 100, alpha: 0.5 };
	await sharp({ create: { width: 400, height: 100, channels: 4, background } })
		.png()
		.toFile(file);

	const { files } = await encodeImage(file, { widths: [100, 200], quality: 80, format: 'png' });

	for (const { bytes } of files) {
		const [red] = await sharp(bytes).raw().toBuffer();
		expect(Math.abs(red! - 100)).toBeLessThanOrEqual(5);
	}
});

it('gives the place of an image that fails to the next one', async () => {
	const broken = path.join(path.dirname(photo), 'broken.jpg');
	fs.writeFileSync(broken, 'not an image');
	const options = { widths: [400], quality: 80, format: 'webp' } as const;

	const failures = await Promise.allSettled(Array.from({ length: 8 }, () => encodeImage(broken, options)));

	expect(failures.every(({ status }) => status === 'rejected')).toBe(true);
	expect((await encodeImage(photo, options)).files).toHaveLength(1);
});
