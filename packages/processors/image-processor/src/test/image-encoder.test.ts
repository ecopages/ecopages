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
	expect(images.map((files) => files.map(({ width }) => width))).toEqual(Array(12).fill([400, 800]));
});

it('gives the place of an image that fails to the next one', async () => {
	const broken = path.join(path.dirname(photo), 'broken.jpg');
	fs.writeFileSync(broken, 'not an image');
	const options = { widths: [400], quality: 80, format: 'webp' } as const;

	const failures = await Promise.allSettled(Array.from({ length: 8 }, () => encodeImage(broken, options)));

	expect(failures.every(({ status }) => status === 'rejected')).toBe(true);
	expect(await encodeImage(photo, options)).toHaveLength(1);
});
