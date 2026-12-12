import { createRequire } from 'node:module';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';

/** One Fontsource family: the package, its file prefix and the weights to copy, latin subset, normal style. */
export type FontsourceFace = {
	pkg: string;
	family: string;
	weights: readonly number[];
};

export type CopyFontAssetsOptions = {
	faces: readonly FontsourceFace[];
	/** The folder the `.woff2` files are written to, emptied first, usually under `src/public/`. */
	destination: string;
	/** Where the Fontsource packages are resolved from; the project's `package.json` or a file inside the project. */
	resolveFrom: string;
};

/**
 * Copies Fontsource `.woff2` files to a public folder, as `<family>-latin-<weight>-normal.woff2`, so the site's
 * `@font-face` rules can point at a stable URL.
 *
 * @remarks
 * Fontsource's own stylesheets use relative `url()`s that the CSS pipeline inlines without copying the font files,
 * so a site that wants self-hosted fonts copies them before it builds. The destination is emptied first, so a
 * weight dropped from `faces` does not linger.
 * @returns The absolute paths written.
 */
export async function copyFontAssets({ faces, destination, resolveFrom }: CopyFontAssetsOptions): Promise<string[]> {
	const require = createRequire(resolveFrom);
	await fileSystem.removeAsync(destination);
	await fileSystem.ensureDirAsync(destination);

	const written: string[] = [];
	for (const { pkg, family, weights } of faces) {
		const packageRoot = path.dirname(require.resolve(`${pkg}/package.json`));
		for (const weight of weights) {
			const file = `${family}-latin-${weight}-normal.woff2`;
			const target = path.join(destination, file);
			await fileSystem.copyFileAsync(path.join(packageRoot, 'files', file), target);
			written.push(target);
		}
	}
	return written;
}
