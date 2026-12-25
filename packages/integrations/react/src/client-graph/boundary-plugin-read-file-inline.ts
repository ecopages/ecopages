import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { assertInlinedFileAllowed, type DevTransformFileAccess } from '@ecopages/core/integration/build';

const READ_FILE_SYNC_PATTERN =
	/\bfs\.readFileSync\s*\(\s*path\.resolve\s*\(\s*(['"`])([^'"`\n]+)\1\s*\)\s*,\s*['"`]utf-?8['"`]\s*\)/g;

/**
 * The value of a placeholder string, which `JSON.stringify` writes as `"\u0000ecopages-inline-read-file:<index>"`.
 *
 * @remarks
 * The NUL keeps it apart from any string a source could hold by accident.
 */
const PLACEHOLDER_PREFIX = '\0ecopages-inline-read-file:';
const PLACEHOLDER_PATTERN = /"\\u0000ecopages-inline-read-file:(\d+)"/g;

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
 * Replaces each `fs.readFileSync(path.resolve(...), 'utf8')` call whose target file exists with a placeholder string,
 * and each other one with `""`.
 *
 * @remarks
 * Nothing is read here: the boundary transform first removes the server-only code, such as a Page's `props`, and
 * {@link resolveInlinedReads} then reads only the files whose placeholders the browser module keeps.
 *
 * @returns The rewritten source, whether it changed, and the file each placeholder stands for, by index.
 */
export function inlineReadFileSyncCalls(
	source: string,
	sourcePath: string,
	absWorkingDir: string,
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
		inlinedFiles.push(absolutePath);
		return JSON.stringify(`${PLACEHOLDER_PREFIX}${inlinedFiles.length - 1}`);
	});

	return { transformed, modified, inlinedFiles };
}

/**
 * Puts the content of each file whose placeholder survived the boundary transform into `code`.
 *
 * @param projectRoot - The app root, which the error for a file that can hold secrets names files from.
 * @param access - The dev server's access policy, in a dev compile: a file it does not authorize fails the compile
 * and is never opened. A build reads from disk, and a file it cannot read inlines `""`.
 * @throws For a file browser code may not hold, such as `.env`, in dev and in a build.
 * @returns The code and the files it inlined, which the module's build declares as watch files.
 */
export function resolveInlinedReads(
	code: string,
	inlinedFiles: readonly string[],
	sourcePath: string,
	projectRoot: string,
	access: DevTransformFileAccess | undefined,
): { code: string; files: string[] } {
	const files = new Set<string>();
	const resolved = code.replace(PLACEHOLDER_PATTERN, (_match, index: string) => {
		const file = inlinedFiles[Number(index)];
		if (file === undefined) throw new Error(`[ecopages-react] ${sourcePath} names no inlined file ${index}.`);
		assertInlinedFileAllowed(projectRoot, sourcePath, file);
		files.add(file);
		return JSON.stringify(readInlinedFile(file, sourcePath, access) ?? '');
	});
	return { code: resolved, files: [...files] };
}

function readInlinedFile(file: string, sourcePath: string, access: DevTransformFileAccess | undefined) {
	if (!access) {
		try {
			return fileSystem.readFileSync(file);
		} catch {
			return undefined;
		}
	}
	const authorized = access.authorize(file);
	if (!authorized)
		throw new Error(`[ecopages-react] ${sourcePath} inlines ${file}, a file the dev server may not read.`);
	return authorized.read();
}
