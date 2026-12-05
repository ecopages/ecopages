import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import type { DevTransformFileAccess } from '@ecopages/core/integration';

const READ_FILE_SYNC_PATTERN =
	/\bfs\.readFileSync\s*\(\s*path\.resolve\s*\(\s*(['"`])([^'"`\n]+)\1\s*\)\s*,\s*['"`]utf-?8['"`]\s*\)/g;

function inferProjectRootFromSourcePath(filePath: string): string | undefined {
	const parts = filePath.split('/');
	const srcIndex = parts.lastIndexOf('src');
	if (srcIndex <= 0) return undefined;
	return parts.slice(0, srcIndex).join('/');
}

function resolveReadFileCandidate(relPath: string, sourcePath: string, absWorkingDir: string): string | undefined {
	const sourceDir = path.dirname(sourcePath);
	const inferredProjectRoot = inferProjectRootFromSourcePath(sourcePath);
	const candidates = [
		path.resolve(absWorkingDir, relPath),
		path.resolve(path.cwd(), relPath),
		path.resolve(sourceDir, relPath),
		...(inferredProjectRoot ? [path.resolve(inferredProjectRoot, relPath)] : []),
	];
	return candidates.find((candidate) => fileSystem.exists(candidate));
}

/**
 * A reader of `file` for the client graph: through the dev server's access policy when `access` is given, which is
 * checked now, before anything opens the file, and from disk otherwise, as in a build.
 *
 * @throws When `access` denies an existing file, with `purpose` saying what wanted it.
 */
export function authorizeRead(file: string, access: DevTransformFileAccess | undefined, purpose: string): () => string {
	const authorized = access?.authorize(file);
	if (!access || (authorized === undefined && !fileSystem.exists(file))) return () => fileSystem.readFileSync(file);
	if (authorized === undefined) {
		throw new Error(`[ecopages-react] ${purpose} ${file}, a file the dev server may not read.`);
	}
	return () => {
		const contents = authorized.read();
		if (contents === undefined) throw new Error(`[ecopages-react] ${file} no longer exists.`);
		return contents;
	};
}

/**
 * Inlines `fs.readFileSync(path.resolve(...), 'utf8')` calls when the target file exists.
 *
 * @param access - The dev server's access policy, in a dev compile: a file it denies fails the compile instead of
 * being read.
 * @returns The rewritten source, whether it changed, and the files it inlined.
 */
export function inlineReadFileSyncCalls(
	source: string,
	sourcePath: string,
	absWorkingDir: string,
	access?: DevTransformFileAccess,
): { transformed: string; modified: boolean; inlinedFiles: string[] } {
	const inlinedFiles: string[] = [];
	if (!source.includes('readFileSync')) {
		return { transformed: source, modified: false, inlinedFiles };
	}

	let modified = false;
	const transformed = source.replace(READ_FILE_SYNC_PATTERN, (_match, _q, relPath) => {
		modified = true;
		const absolutePath = resolveReadFileCandidate(relPath, sourcePath, absWorkingDir);
		if (!absolutePath) return '""';
		const read = authorizeRead(absolutePath, access, `${sourcePath} inlines`);
		try {
			const contents = read();
			inlinedFiles.push(absolutePath);
			return JSON.stringify(contents);
		} catch {
			return '""';
		}
	});

	return { transformed, modified, inlinedFiles };
}
