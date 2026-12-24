import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';

const DENIED_FILE_NAMES = new Set(['.env', '.npmrc', '.yarnrc.yml']);
const DENIED_EXTENSIONS = new Set(['.crt', '.pem', '.key', '.p12', '.pfx', '.cer', '.der']);

/**
 * Whether the path `file` names a file that is denied: the dev server never serves it, and a build never copies it for
 * code that names it, whatever folder holds it.
 *
 * @remarks
 * Vite 8's default `server.fs.deny`, matched as Vite matches it, without case and at any depth: `.env`, `.env.*`,
 * `*.{crt,pem,key,p12,pfx,cer,der}`, `.npmrc`, `.yarnrc.yml`, and any file inside a `.git` folder. A file named `.git`,
 * such as a worktree's pointer, is not inside one.
 */
export function isDeniedFile(file: string): boolean {
	const segments = file.toLowerCase().split('/');
	const name = segments.at(-1) ?? '';
	return (
		DENIED_FILE_NAMES.has(name) ||
		name.startsWith('.env.') ||
		DENIED_EXTENSIONS.has(path.extname(name)) ||
		segments.slice(0, -1).includes('.git')
	);
}

/** `file` with the first symbolic link on its way replaced by the link's target, or `undefined` when it has none. */
function followFirstLink(file: string): string | undefined {
	const segments = file.split('/');
	for (let count = 2; count <= segments.length; count++) {
		const link = segments.slice(0, count).join('/');
		if (!fileSystem.lstat(link).isSymbolicLink) continue;
		const target = path.resolve(path.dirname(link), path.fromNative(fileSystem.readlink(link)));
		return path.join(target, ...segments.slice(count));
	}
	return undefined;
}

/** The most links one path is followed through, as Linux limits it. */
const MAX_LINKS = 40;

/**
 * Whether `file` as written, any path a symbolic link on its way leads through, or `realFile`, the file it ends at, is
 * denied ({@link isDeniedFile}).
 *
 * @remarks
 * A `.env` that links to `env/production` holds a secret though the file it ends at has another name, and so does a
 * plain name that reaches it through that link. A path that cannot be followed counts as denied.
 */
export function reachesDeniedFile(file: string, realFile: string): boolean {
	if (isDeniedFile(file) || isDeniedFile(realFile)) return true;
	let current: string | undefined = file;
	try {
		for (let links = 0; current !== realFile && links < MAX_LINKS; links++) {
			current = followFirstLink(current);
			if (current === undefined) return false;
			if (isDeniedFile(current)) return true;
		}
	} catch {
		return true;
	}
	return current !== realFile;
}
