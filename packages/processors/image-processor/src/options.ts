import type { EncodingOptions } from './image-encoder.ts';

/** The options of `imageProcessorPlugin()`, all optional. */
export type ImageProcessorOptions = Partial<EncodingOptions>;

const DEFAULT_OPTIONS: EncodingOptions = { widths: [320, 640, 960, 1280, 1920], quality: 80, format: 'webp' };

const FORMATS: ReadonlySet<unknown> = new Set<EncodingOptions['format']>(['webp', 'avif', 'jpeg', 'png']);

const isWidth = (value: unknown): boolean => Number.isInteger(value) && Number(value) > 0;

/** What each option must be, and whether a value is that. */
const RULES: Readonly<Record<keyof EncodingOptions, { needs: string; accepts: (value: unknown) => boolean }>> = {
	widths: {
		needs: 'a list of one or more whole numbers above 0',
		accepts: (value) => Array.isArray(value) && value.length > 0 && value.every(isWidth),
	},
	quality: {
		needs: 'a whole number from 1 to 100',
		accepts: (value) => isWidth(value) && Number(value) <= 100,
	},
	format: { needs: '"webp", "avif", "jpeg" or "png"', accepts: (value) => FORMATS.has(value) },
};

/**
 * The options with the default in place of each one that is missing or `undefined`.
 *
 * @throws When an option is unknown or has a value sharp cannot encode with, naming it.
 */
export function resolveEncodingOptions(options: ImageProcessorOptions): EncodingOptions {
	const given = Object.entries(options).filter(([, value]) => value !== undefined);
	const unknown = Object.keys(options).filter((name) => !Object.hasOwn(RULES, name));
	if (unknown.length > 0) {
		throw new Error(
			`[@ecopages/image-processor] Unknown option ${unknown.map((name) => JSON.stringify(name)).join(', ')}. imageProcessorPlugin() takes widths, quality and format.`,
		);
	}
	for (const [name, value] of given) {
		const { needs, accepts } = RULES[name as keyof EncodingOptions];
		if (!accepts(value)) {
			throw new Error(
				`[@ecopages/image-processor] The option "${name}" is ${JSON.stringify(value)}, but it must be ${needs}.`,
			);
		}
	}
	return { ...DEFAULT_OPTIONS, ...Object.fromEntries(given) };
}
