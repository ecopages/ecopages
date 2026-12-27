/**
 * The attributes of an `<img>` or a `<source>` that shows an imported image, for any renderer.
 * @module @ecopages/image-processor/attributes
 */

/** An image a module imported: the URL of its largest file, that file's size, and every file a browser may pick. */
export type ImageSource = {
	readonly src: string;
	readonly width: number;
	readonly height: number;
	/** Each encoded file with its width, as in `/a.webp 320w, /b.webp 640w`; absent when there is one file. */
	readonly srcset?: string;
};

/** What every `EcoImage` takes besides the attributes of its renderer's own `<img>`. */
export interface ImageOwnProps {
	/** The text that stands for the image; `''` for one that is only decoration. */
	alt: string;
	/** The width of the box in CSS pixels; follows from `height`, or else from the image. */
	width?: number | `${number}`;
	/** The height of the box in CSS pixels; follows from `width`, or else from the image. */
	height?: number | `${number}`;
	/** Loads the image at once and before others: for the one a visitor sees first. */
	priority?: boolean;
}

/** The props of {@link imageAttributes}: {@link ImageOwnProps} and any other attribute of the `<img>`. */
export interface ImageProps extends ImageOwnProps {
	readonly [attribute: string]: unknown;
}

/** The attributes only an `<img>` has, by their HTML names, besides those an {@link ImageSource} decides. */
export interface ImgOnlyAttributes {
	crossorigin?: 'anonymous' | 'use-credentials' | '';
	decoding?: 'async' | 'auto' | 'sync';
	elementtiming?: string;
	fetchpriority?: 'auto' | 'high' | 'low';
	ismap?: boolean;
	loading?: 'eager' | 'lazy';
	referrerpolicy?: ReferrerPolicy;
	sizes?: string;
	usemap?: string;
}

/** The attributes {@link imageAttributes} writes besides the source and size of an image, as HTML and React name them. */
type GeneratedAttribute = 'decoding' | 'fetchpriority' | 'fetchPriority' | 'loading' | 'sizes';

/** `Attributes` of an `<img>`, where `null` leaves out one that {@link imageAttributes} would write. */
export type WithoutGenerated<Attributes> = {
	[Name in keyof Attributes]: Name extends GeneratedAttribute ? Attributes[Name] | null : Attributes[Name];
};

/** What {@link imageAttributes} returns; the other attributes it was given are there too, but not in the type. */
export type ImageAttributes = Required<Pick<ImageOwnProps, 'alt' | 'width' | 'height'>> &
	Pick<ImgOnlyAttributes, 'decoding' | 'fetchpriority' | 'loading' | 'sizes'> & { src: string; srcset?: string };

/** Matches a name that would end its attribute, or its tag, and start another. */
const UNSAFE_ATTRIBUTE_NAME = /[\s"'<>/=]/u;

/** The attributes an image source decides, which other names in the same letters replace. */
const GENERATED_NAMES: ReadonlySet<string> = new Set([
	'src',
	'srcset',
	'sizes',
	'width',
	'height',
	'alt',
	'loading',
	'decoding',
	'fetchpriority',
]);

/**
 * The attributes of an `<img>` that shows `source`, by their HTML names.
 *
 * @remarks
 * `width` and `height` are always there, so the browser keeps the room before the file arrives. They give the shape of
 * the box; CSS gives its rendered size. An image loads lazily unless it has `priority`, and a lazy one lets the browser
 * pick the file by the real size of the box (`sizes="auto"`), with a guess from the width for browsers without it.
 *
 * An attribute in `props` wins over a generated one, in any case, and `null` leaves it out. Each attribute is there
 * once, because HTML keeps the first of two that differ only in case. A name that is no attribute name is left out.
 */
export function imageAttributes(source: ImageSource, { priority, ...props }: ImageProps): ImageAttributes {
	const given = collectGivenAttributes(props);
	const { width, height, isSized } = resolveBox(source, given);
	const loading = given.loading === undefined ? (priority ? 'eager' : 'lazy') : given.loading;
	const slot = isSized ? `(min-width: ${width}px) ${width}px, 100vw` : '100vw';
	const attributes = {
		src: source.src,
		...(source.srcset ? { srcset: source.srcset, sizes: loading === 'lazy' ? `auto, ${slot}` : slot } : {}),
		width,
		height,
		loading,
		...(priority ? { fetchpriority: 'high' } : { decoding: 'async' }),
		...given,
	};
	const present: Record<string, unknown> = Object.fromEntries(
		Object.entries(attributes).filter(([, value]) => value !== null),
	);
	return present as ImageAttributes;
}

/**
 * The attributes of a `<source>` in a `<picture>` that offers `source`, by their HTML names.
 *
 * @remarks
 * Write `media`, and `sizes` when the image is narrower than the window, next to them. The `<img>` of the picture sets
 * the text and the loading.
 */
export function sourceAttributes(source: ImageSource): { srcset: string; width: number; height: number } {
	return { srcset: source.srcset ?? source.src, width: source.width, height: source.height };
}

/** The attributes a caller passes, each once by its last value, with the generated ones under their HTML names. */
function collectGivenAttributes(props: Readonly<Record<string, unknown>>): Record<string, unknown> {
	const byName = new Map<string, [name: string, value: unknown]>();
	for (const [name, value] of Object.entries(props)) {
		if (value === undefined || name === '' || UNSAFE_ATTRIBUTE_NAME.test(name)) continue;
		const lowerCased = name.toLowerCase();
		byName.set(lowerCased, [GENERATED_NAMES.has(lowerCased) ? lowerCased : name, value]);
	}
	return Object.fromEntries(byName.values());
}

/** The box of an image, whose missing side follows from the other by the shape of the image. */
function resolveBox(
	source: ImageSource,
	given: Readonly<Record<string, unknown>>,
): { width: number; height: number; isSized: boolean } {
	const width = toPixels(given.width);
	const height = toPixels(given.height);
	if (width !== undefined) {
		return { width, height: height ?? Math.round((width * source.height) / source.width), isSized: true };
	}
	if (height !== undefined) {
		return { width: Math.round((height * source.width) / source.height), height, isSized: true };
	}
	return { width: source.width, height: source.height, isSized: false };
}

function toPixels(value: unknown): number | undefined {
	const pixels = typeof value === 'number' ? value : typeof value === 'string' ? Number.parseFloat(value) : NaN;
	return Number.isFinite(pixels) && pixels > 0 ? pixels : undefined;
}
