import { contentHash } from '@ecopages/core/processor';
import { fileSystem } from '@ecopages/file-system';
import type { OutputInfo, Sharp } from 'sharp';

/** How the plugin encodes every image. */
export interface EncodingOptions {
	/** Widths to encode, in pixels, for the browser to pick from; none is larger than the image itself. */
	widths: readonly number[];
	/** Quality from 1 to 100; `png` is lossless and has none. */
	quality: number;
	format: 'webp' | 'avif' | 'jpeg' | 'png';
}

/** One encoded file. */
export interface EncodedImage {
	bytes: Buffer;
	width: number;
	height: number;
}

/** One image at each of its widths. */
export interface EncodedWidths {
	/** The hash of the bytes that were encoded. */
	imageHash: string;
	/** From the smallest. */
	files: EncodedImage[];
}

/** The input formats that may hold an animation. */
const ANIMATED_INPUTS: ReadonlySet<string> = new Set(['gif', 'webp']);

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * Whether `input` is an animated PNG.
 *
 * @remarks
 * sharp reads one as a still image and does not tell, so this looks for the `acTL` chunk, which an animated PNG has
 * before its pixels (`IDAT`). Each chunk is its length, its type, the data and a checksum, and the data of `acTL` starts
 * with the number of frames; a PNG with one frame is a still image.
 */
export function isAnimatedPng(input: Buffer): boolean {
	if (!input.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) return false;
	for (let offset = PNG_SIGNATURE.length; offset + 8 <= input.length;) {
		const type = input.toString('latin1', offset + 4, offset + 8);
		if (type === 'acTL') return offset + 12 <= input.length && input.readUInt32BE(offset + 8) > 1;
		if (type === 'IDAT') return false;
		offset += input.readUInt32BE(offset) + 12;
	}
	return false;
}

/** libuv runs four jobs at a time by default; more images at once would only hold more of them in memory. */
export const MAX_CONCURRENT_IMAGES = 4;

let running = 0;
const waiting: Array<() => void> = [];

/** Runs `encode` once fewer than {@link MAX_CONCURRENT_IMAGES} run in this process. */
async function limited<T>(encode: () => Promise<T>): Promise<T> {
	if (running >= MAX_CONCURRENT_IMAGES) await new Promise<void>((resolve) => waiting.push(resolve));
	else running += 1;
	try {
		return await encode();
	} finally {
		const next = waiting.shift();
		if (next) next();
		else running -= 1;
	}
}

/**
 * The widths to encode an image of `width` pixels at, from the smallest: the configured ones it is larger than, and its
 * own width, or the largest configured one if that is smaller.
 */
export function selectWidths(width: number, configured: readonly number[]): number[] {
	const largest = Math.min(width, Math.max(...configured));
	return [...new Set([...configured.filter((candidate) => candidate < largest), largest])].sort((a, b) => a - b);
}

/**
 * Encodes the image at `file` at each width of {@link selectWidths}, from the smallest.
 *
 * @remarks
 * A photo is turned as its EXIF orientation says, and its sizes are those of the turned photo. A transparent image gets
 * a white background in a format without transparency (`jpeg`). An animation stays one as `webp` and fails in the other
 * formats, which would keep only its first frame. An animated PNG always fails, since sharp reads no more than that
 * frame. A `png` is written without a quality, for which sharp would cut its colours to 256. sharp loads on the first call, so a process that finds every image in
 * the cache never loads it. It gets the bytes, not the path: given a path it keeps the file open, which stops Windows
 * from deleting it, and may reuse what it read before an edit.
 *
 * The file is decoded once, which takes most of the time for a large photo, and each width is made from the pixels of the
 * largest one. An animation is decoded for each width, because those pixels would not tell its frames apart.
 *
 * An image takes one of the {@link MAX_CONCURRENT_IMAGES} places from the read to its last width, so the images that wait
 * hold no memory.
 */
export function encodeImage(file: string, options: EncodingOptions): Promise<EncodedWidths> {
	return limited(() => encodeWidths(file, options));
}

/**
 * What sharp needs to read raw pixels it wrote.
 *
 * @remarks
 * Its `info` also says that the resize worked on premultiplied pixels. Passed on, that makes sharp divide them by their
 * alpha once more, which brightens every pixel that is partly clear.
 */
function shapeOf({ width, height, channels }: OutputInfo): Pick<OutputInfo, 'width' | 'height' | 'channels'> {
	return { width, height, channels };
}

async function encodeWidths(file: string, options: EncodingOptions): Promise<EncodedWidths> {
	const { default: sharp } = await import('sharp');
	const input = fileSystem.readFileAsBuffer(file);
	if (isAnimatedPng(input)) {
		throw new Error(
			'it is an animated PNG, of which only the first frame would be kept; save it as an animated WebP',
		);
	}
	const { autoOrient, format, pages = 1, hasAlpha } = await sharp(input).metadata();
	const isAnimated = pages > 1 && ANIMATED_INPUTS.has(format);
	if (isAnimated && options.format !== 'webp') {
		throw new Error(
			`it is animated, which only the "webp" format keeps, and the image Processor writes "${options.format}"`,
		);
	}
	const widths = selectWidths(autoOrient.width, options.widths);
	const upright = sharp(input, { animated: isAnimated }).autoOrient();
	const largest = widths[widths.length - 1]!;
	const decoded = isAnimated
		? undefined
		: await upright.resize({ width: largest }).raw().toBuffer({ resolveWithObject: true });
	const encodeAt = async (width: number): Promise<EncodedImage> => {
		let image: Sharp = (decoded ? sharp(decoded.data, { raw: shapeOf(decoded.info) }) : upright.clone()).resize({
			width,
		});
		if (hasAlpha && options.format === 'jpeg') image = image.flatten({ background: '#ffffff' });
		const { data, info } = await image
			.toFormat(options.format, options.format === 'png' ? {} : { quality: options.quality })
			.toBuffer({ resolveWithObject: true });
		return { bytes: data, width: info.width, height: info.pageHeight ?? info.height };
	};
	return { imageHash: contentHash(input), files: await Promise.all(widths.map(encodeAt)) };
}
