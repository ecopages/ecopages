import { path } from '@ecopages/file-system/path';

const DENIED_FILE_NAMES = new Set(['.env', '.npmrc', '.yarnrc.yml']);
const DENIED_EXTENSIONS = new Set(['.crt', '.pem', '.key', '.p12', '.pfx', '.cer', '.der']);

/**
 * Whether `realFile` is a file that may hold a secret: the dev server never serves it, and a build never copies it
 * for code that names it, whatever folder holds it.
 *
 * @remarks
 * Vite 8's default `server.fs.deny`, matched as Vite matches it, without case and at any depth: `.env`, `.env.*`,
 * `*.{crt,pem,key,p12,pfx,cer,der}`, `.npmrc`, `.yarnrc.yml`, and any file inside a `.git` folder. A file named `.git`,
 * such as a worktree's pointer, is not inside one.
 */
export function isDeniedFile(realFile: string): boolean {
	const segments = realFile.toLowerCase().split('/');
	const name = segments.at(-1) ?? '';
	return (
		DENIED_FILE_NAMES.has(name) ||
		name.startsWith('.env.') ||
		DENIED_EXTENSIONS.has(path.extname(name)) ||
		segments.slice(0, -1).includes('.git')
	);
}
