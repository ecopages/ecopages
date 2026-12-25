import { fileSystem } from '@ecopages/file-system';
import type { Sharp } from 'sharp';

/** How the plugin encodes every image. */
export interface EncodingOptions {
	/** Widths to encode, in pixels, for the browser to pick from; none is larger than the image itself. */
	widths: readonly number[];
	/** Quality from 1 to 100. */
	quality: number;
	format: 'webp' | 'avif' | 'jpeg' | 'png';
}

/** One encoded file. */
export interface EncodedImage {
	bytes: Buffer;
	width: number;
	height: number;
}

/** The input formats that may hold an animation. */
const ANIMATED_INPUTS: ReadonlySet<string> = new Set(['gif', 'webp']);

/** libuv runs four jobs at a time by default; more would only hold more decoded pictures in memory. */
const MAX_CONCURRENT_ENCODES = 4;

let running = 0;
const waiting: Array<() => void> = [];

/** Runs `encode` once fewer than {@link MAX_CONCURRENT_ENCODES} run in this process. */
async function limited<T>(encode: () => Promise<T>): Promise<T> {
	if (running >= MAX_CONCURRENT_ENCODES) await new Promise<void>((resolve) => waiting.push(resolve));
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
	const largest = Math.min(width, configured.length > 0 ? Math.max(...configured) : width);
	return [...new Set([...configured.filter((candidate) => candidate < largest), largest])].sort((a, b) => a - b);
}

/**
 * Encodes the image at `file` at each width of {@link selectWidths}, from the smallest.
 *
 * @remarks
 * A photo is turned as its EXIF orientation says, and its sizes are those of the turned photo. A transparent image gets
 * a white background in a format without transparency (`jpeg`). An animation stays one as `webp` and fails in the other
 * formats, which would keep only its first frame. sharp loads on the first call, so a process that finds every image in
 * the cache never loads it. It gets the bytes, not the path: given a path it keeps the file open, which stops Windows
 * from deleting it, and may reuse what it read before an edit.
 */
export async function encodeImage(file: string, options: EncodingOptions): Promise<EncodedImage[]> {
	const { default: sharp } = await import('sharp');
	const input = fileSystem.readFileAsBuffer(file);
	const { autoOrient, format, pages = 1, hasAlpha } = await sharp(input).metadata();
	const isAnimated = pages > 1 && ANIMATED_INPUTS.has(format);
	if (isAnimated && options.format !== 'webp') {
		throw new Error(
			`it is animated, which only the "webp" format keeps, and the image Processor writes "${options.format}"`,
		);
	}
	const encodeAt = async (width: number): Promise<EncodedImage> => {
		let image: Sharp = sharp(input, { animated: isAnimated }).autoOrient().resize({ width });
		if (hasAlpha && options.format === 'jpeg') image = image.flatten({ background: '#ffffff' });
		const { data, info } = await image
			.toFormat(options.format, { quality: options.quality })
			.toBuffer({ resolveWithObject: true });
		return { bytes: data, width: info.width, height: info.pageHeight ?? info.height };
	};
	return Promise.all(selectWidths(autoOrient.width, options.widths).map((width) => limited(() => encodeAt(width))));
}
