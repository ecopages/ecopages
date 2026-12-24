import path from 'node:path';
import { fileSystem } from '@ecopages/file-system';
import sharp from 'sharp';

/** Outside `dist/`, which a build empties. */
const UPLOADS_DIR = path.resolve('uploads');
const MAX_WIDTH = 1920;

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/** The public URL of an uploaded image, which `src/pages/uploads/[id].api.ts` serves. */
export function uploadUrl(id: string): string {
	return `/uploads/${id}`;
}

/**
 * Encodes an image as WebP and stores it.
 *
 * @returns The id of the stored image, or `null` when `bytes` is not an image `sharp` can read. Nothing is written then.
 */
export async function saveUpload(bytes: Uint8Array): Promise<string | null> {
	const encoded = await sharp(bytes)
		.rotate()
		.resize({ width: MAX_WIDTH, withoutEnlargement: true })
		.webp({ quality: 80 })
		.toBuffer()
		.catch(() => null);
	if (!encoded) return null;

	const id = crypto.randomUUID();
	await fileSystem.writeAsync(path.join(UPLOADS_DIR, `${id}.webp`), encoded);
	return id;
}

/** Reads a stored image; `id` must be a UUID, so it cannot name a file outside the folder. */
export async function readUpload(id: string): Promise<Uint8Array<ArrayBuffer> | null> {
	const file = path.join(UPLOADS_DIR, `${id}.webp`);
	return fileSystem.exists(file) ? new Uint8Array(await fileSystem.readFileAsBuffer(file)) : null;
}
