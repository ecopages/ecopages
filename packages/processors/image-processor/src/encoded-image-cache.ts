import { randomUUID } from 'node:crypto';
import { contentHash, distPublicUrl, writeHashedBrowserAsset } from '@ecopages/core/processor';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import type { ImageSource } from './attributes.ts';
import { encodeImage, type EncodingOptions } from './image-encoder.ts';

/** Raise it when {@link encodeImage} gives other bytes for the same image and options. */
const ENCODER_VERSION = 3;

/**
 * How long a file no entry names is kept: another build of the app writes the files of an image before the entry that
 * names them.
 */
const UNNAMED_FILE_LIFETIME_MS = 60 * 60 * 1000;

/** The files one image was encoded into. */
interface CacheEntry {
	/**
	 * The image, relative to the app's root, so a cache restored in another folder is still valid; absolute for one on
	 * another Windows drive.
	 */
	source: string;
	/** What the files depend on: the bytes of the image and the encoding options. */
	key: string;
	/** From the smallest. */
	files: Array<{ name: string; width: number; height: number }>;
}

/** Where an app keeps its encoded images and where it serves them from. */
export interface EncodedImageLocations {
	rootDir: string;
	/** The folder kept between builds. */
	cacheDir: string;
	/** The folder of the client output the files are copied into. */
	outputDir: string;
	/** The client output, which holds `outputDir`. */
	distDir: string;
	basePath: string;
}

/**
 * Encodes images, keeps the files between builds, and copies those of the images a build imports into its output.
 *
 * @remarks
 * Each image has one entry in the cache, by its path, which an edit replaces, and its files are named by a hash of their
 * bytes. The cache is outside the client output, which every build empties, so a build that changes no image encodes none,
 * and one that no longer imports an image does not deploy it.
 */
export class EncodedImageCache {
	private readonly pending = new Map<string, Promise<ImageSource>>();
	private readonly locations: EncodedImageLocations;
	private readonly options: EncodingOptions;
	private readonly filesDir: string;

	constructor(locations: EncodedImageLocations, options: EncodingOptions) {
		this.locations = locations;
		this.options = options;
		this.filesDir = path.join(locations.cacheDir, 'files');
	}

	/**
	 * The source of the image at `file`, with its files in the client output.
	 *
	 * @remarks
	 * The server and the browser build import the same image at once, so calls for the same bytes share one encode.
	 */
	load(file: string): Promise<ImageSource> {
		const key = this.keyOf(contentHash(fileSystem.readFileAsBuffer(file)));
		const id = `${file}\0${key}`;
		const pending = this.pending.get(id);
		if (pending) return pending;
		const loading = this.loadOnce(file, key).finally(() => this.pending.delete(id));
		this.pending.set(id, loading);
		return loading;
	}

	private keyOf(imageHash: string): string {
		const { widths, quality, format } = this.options;
		return JSON.stringify([ENCODER_VERSION, imageHash, format, quality, widths]);
	}

	/** Removes the entries of images that are gone, and the files no entry has named for {@link UNNAMED_FILE_LIFETIME_MS}. */
	prune(): void {
		if (!fileSystem.exists(this.locations.cacheDir)) return;
		const used = new Set<string>();
		for (const { name } of fileSystem.readdir(this.locations.cacheDir)) {
			if (!name.endsWith('.json')) continue;
			const entryPath = path.join(this.locations.cacheDir, name);
			const entry = this.readEntry(entryPath);
			if (entry && fileSystem.exists(path.resolve(this.locations.rootDir, entry.source))) {
				for (const file of entry.files) used.add(file.name);
			} else {
				fileSystem.remove(entryPath);
			}
		}
		if (!fileSystem.exists(this.filesDir)) return;
		for (const { name } of fileSystem.readdir(this.filesDir)) {
			if (!used.has(name) && this.isOld(name)) fileSystem.remove(path.join(this.filesDir, name));
		}
	}

	/** Whether a file was written long ago, or was removed by another build in the meantime. */
	private isOld(name: string): boolean {
		const file = this.cached(name);
		return !fileSystem.exists(file) || Date.now() - fileSystem.stat(file).mtimeMs > UNNAMED_FILE_LIFETIME_MS;
	}

	private async loadOnce(file: string, key: string): Promise<ImageSource> {
		const source = path.relative(this.locations.rootDir, file);
		const entryPath = path.join(this.locations.cacheDir, `${contentHash(source)}.json`);
		const cached = this.readEntry(entryPath);
		const isFresh = cached?.key === key && cached.files.every(({ name }) => fileSystem.exists(this.cached(name)));
		if (isFresh) return this.publish(cached.files);
		const entry: CacheEntry = { source, ...(await this.encode(file)) };
		this.write(entryPath, JSON.stringify(entry));
		return this.publish(entry.files);
	}

	/** Its key names the bytes that were encoded: an edit can change the image while it waits for its turn. */
	private async encode(file: string): Promise<Pick<CacheEntry, 'key' | 'files'>> {
		const { imageHash, files } = await encodeImage(file, this.options);
		return {
			key: this.keyOf(imageHash),
			files: files.map(({ bytes, width, height }) => {
				const name = `${contentHash(bytes)}.${this.options.format}`;
				this.write(this.cached(name), bytes);
				return { name, width, height };
			}),
		};
	}

	private publish(files: CacheEntry['files']): ImageSource {
		const { basePath, distDir, outputDir } = this.locations;
		const candidates = files.map(({ name, width, height }) => {
			const written = writeHashedBrowserAsset({
				bytes: fileSystem.readFileAsBuffer(this.cached(name)),
				directory: outputDir,
				extension: path.extname(name),
			});
			return { src: distPublicUrl(basePath, distDir, written), width, height };
		});
		const largest = candidates[candidates.length - 1]!;
		if (candidates.length === 1) return largest;
		return { ...largest, srcset: candidates.map(({ src, width }) => `${src} ${width}w`).join(', ') };
	}

	private cached(name: string): string {
		return path.join(this.filesDir, name);
	}

	private readEntry(entryPath: string): CacheEntry | undefined {
		if (!fileSystem.exists(entryPath)) return undefined;
		try {
			const entry = JSON.parse(fileSystem.readFileSync(entryPath)) as Partial<CacheEntry>;
			return entry.source && entry.key && entry.files?.length ? (entry as CacheEntry) : undefined;
		} catch {
			return undefined;
		}
	}

	/** Writes a file in one step, so a build that is stopped, or another one, never leaves or reads half of it. */
	private write(target: string, contents: string | Buffer): void {
		const temporary = `${target}.${randomUUID()}.tmp`;
		fileSystem.ensureDir(path.dirname(target));
		fileSystem.write(temporary, contents);
		fileSystem.rename(temporary, target);
	}
}
