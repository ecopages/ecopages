/**
 * @module @ecopages/file-system/types
 * @description Type definitions for runtime-agnostic file system operations.
 */

/**
 * Options for glob pattern matching.
 */
export interface GlobOptions {
	/** Working directory for glob patterns */
	cwd?: string;
	/** Patterns to ignore */
	ignore?: string[];
	/**
	 * Follow links to folders, matching the files inside under the path through the link, as Node and Vite name a
	 * file reached through a link.
	 *
	 * A function also follows them, and is called with each link to a folder the glob follows, an empty folder
	 * included, as its path relative to `cwd` and its real path.
	 *
	 * @remarks
	 * A link back to a folder the walk is inside, directly or through other links, fails the glob, naming the link,
	 * since following it would never end. Without it, a glob does not enter a linked folder.
	 */
	followSymlinks?: boolean | ((link: string, realPath: string) => void);
}

/** A watched file or directory changed, or a native notification requires a root rescan. */
export interface FileChange {
	type: 'add' | 'change' | 'unlink' | 'addDir' | 'unlinkDir' | 'rescan';
	path: string;
}

/** Options for {@link FileSystem.watch}. */
export interface WatchOptions {
	/**
	 * Called after `watcher.ready` for each file or directory change; filename-less native events can produce rescans
	 * for mapped roots. A file {@link WatchOptions.modifiedSince} reports is the exception: it comes before `ready`.
	 */
	onChange: (change: FileChange) => void;
	/** Called when watching fails, for example on a permission or watch-limit error. */
	onError: (error: unknown) => void;
	/**
	 * Returns whether to skip a path and, when available, its current stats.
	 *
	 * @remarks
	 * Tested before a directory is read, so ignored subdirectories are skipped during initial indexing.
	 * Called without stats, it decides which subtrees native recursive watchers never descend into; return
	 * `true` there only for paths that stay ignored for the watcher's lifetime, such as `node_modules`. On macOS it
	 * also runs for every entry of a watched root on every safety rescan, so keep it cheap and free of side effects.
	 */
	ignored?: (path: string, stats?: FileStats) => boolean;
	/**
	 * Reports each existing file the initial index finds with a modification time at or after this time, in
	 * milliseconds since the epoch, as a `change` before `ready` resolves. It does not apply to paths of a later
	 * {@link FileWatcher.add}.
	 *
	 * @remarks
	 * Indexing takes what it finds for the existing state, so without this an edit made before the watch indexed the
	 * file is never reported. A file dated in the future is not reported, since its date does not tell when it was
	 * edited: a network share whose clock runs ahead can write one.
	 */
	modifiedSince?: number;
}

/** A running watch started by {@link FileSystem.watch}. */
export interface FileWatcher {
	/** Resolves once the watch roots are open and existing paths are indexed; existing entries are not reported. */
	ready: Promise<void>;
	/**
	 * Adds paths to the running subscription and indexes their existing entries without reporting them, except files
	 * modified at or after `modifiedSince`, which are reported as a `change`.
	 *
	 * @param modifiedSince - When the caller read the files, in milliseconds since the epoch. The time of the call by
	 * default.
	 */
	add(paths: readonly string[], modifiedSince?: number): Promise<void>;
	close(): Promise<void>;
}

/** What kind of entry a path is, its size in bytes, and when its content last changed. */
export interface FileStats {
	isFile: boolean;
	isDirectory: boolean;
	isSymbolicLink: boolean;
	size: number;
	mtimeMs: number;
}

/** An entry returned by {@link FileSystem.readdir}. */
export interface DirectoryEntry {
	/** Path relative to the directory that was read, so it can include subdirectories when read recursively. */
	name: string;
	isFile: boolean;
	isDirectory: boolean;
	isSymbolicLink: boolean;
}

/** Options for {@link FileSystem.readdir}. */
export interface ReaddirOptions {
	/** List the entries of every subdirectory too. Symbolic links to directories are not followed. */
	recursive?: boolean;
}

/**
 * File system interface. `NodeFileSystem` implements it on every runtime.
 *
 * @remarks
 * `stat`, `lstat`, `readdir`, `readlink`, `mkdtemp`, `rename` and `moveDirectory` throw the Node error unchanged, so
 * callers can branch on its `code` (for example `ENOENT`).
 */
export interface FileSystem {
	/**
	 * Scan the file system for files matching glob patterns.
	 * @param patterns - Glob patterns to match
	 * @param options - Glob options
	 */
	glob(patterns: string[], options?: GlobOptions): Promise<string[]>;

	/**
	 * Read a file as a string asynchronously.
	 * @param path - Path to the file
	 */
	readFile(path: string): Promise<string>;

	/**
	 * Read a file as a string synchronously.
	 * @param path - Path to the file
	 */
	readFileSync(path: string): string;

	/**
	 * Read a file as a Buffer.
	 * @param path - Path to the file
	 */
	readFileAsBuffer(path: string): Buffer;

	/**
	 * Write contents to a file synchronously.
	 * Creates parent directories if they don't exist.
	 * @param filepath - Path to write to
	 * @param contents - Content to write
	 */
	write(filepath: string, contents: string | Buffer): void;

	/**
	 * Write contents to a file asynchronously.
	 * @param filepath - Path to write to
	 * @param contents - Content to write
	 */
	writeAsync(filepath: string, contents: string | Buffer): Promise<void>;

	/**
	 * Ensure a directory exists, optionally cleaning it first.
	 * @param dirPath - Directory path
	 * @param forceCleanup - If true, remove existing directory first
	 */
	ensureDir(dirPath: string, forceCleanup?: boolean): void;

	/**
	 * Ensure a directory exists asynchronously, optionally cleaning it first.
	 * @param dirPath - Directory path
	 * @param forceCleanup - If true, remove existing directory first
	 */
	ensureDirAsync(dirPath: string, forceCleanup?: boolean): Promise<void>;

	/**
	 * Copy a directory recursively.
	 * @param source - Source directory
	 * @param destination - Destination directory
	 */
	copyDir(source: string, destination: string): void;

	/**
	 * Copy a directory recursively asynchronously.
	 * @param source - Source directory
	 * @param destination - Destination directory
	 */
	copyDirAsync(source: string, destination: string): Promise<void>;

	/**
	 * Remove all contents of a directory.
	 * @param path - Directory path
	 */
	emptyDir(path: string): void;

	/**
	 * Remove all contents of a directory asynchronously.
	 * @param path - Directory path
	 */
	emptyDirAsync(path: string): Promise<void>;

	/**
	 * Check if a path is a directory.
	 * @param path - Path to check
	 */
	isDirectory(path: string): boolean;

	/**
	 * Resolve a path to its canonical absolute form, following symbolic links.
	 * @param path - Path to resolve
	 * @throws If the path does not exist
	 */
	realpath(path: string): string;

	/**
	 * Describe a path, following symbolic links.
	 * @throws If the path does not exist
	 */
	stat(path: string): FileStats;

	/**
	 * Describe a path without following a symbolic link at the end of it.
	 * @throws If the path does not exist
	 */
	lstat(path: string): FileStats;

	/**
	 * List the entries of a directory, in the order the operating system returns them.
	 * @throws If the directory does not exist
	 */
	readdir(path: string, options?: ReaddirOptions): DirectoryEntry[];

	/**
	 * Read the target of a symbolic link as stored, without resolving it.
	 * @throws If the path does not exist or is not a symbolic link
	 */
	readlink(path: string): string;

	/**
	 * Link the directory `linkPath` to the directory `target`: a junction on Windows, which needs no privilege, and a
	 * symbolic link elsewhere. Paths read through the link resolve to `target`.
	 * @throws If `linkPath` exists
	 */
	linkDirectory(target: string, linkPath: string): void;

	/**
	 * Create a uniquely named directory and return its path.
	 * @param prefix - Path prefix; six random characters are appended to it
	 */
	mkdtemp(prefix: string): string;

	/** The operating system's directory for temporary files, to pass to {@link mkdtemp}. */
	tempDir(): string;

	/**
	 * Move a file or directory in one step, replacing an existing file at the destination.
	 * @throws If the source does not exist
	 */
	rename(source: string, destination: string): void;

	/**
	 * Move a directory to a path that holds nothing, on the same volume. Unlike {@link rename}, it never replaces an
	 * empty directory. The parent of `destination` must exist.
	 * @throws With the code `EEXIST` when anything is at `destination`, a link that leads nowhere included
	 */
	moveDirectory(source: string, destination: string): void;

	/**
	 * Check if a path is a directory asynchronously.
	 * @param path - Path to check
	 */
	isDirectoryAsync(path: string): Promise<boolean>;

	/**
	 * Check if a file or directory exists.
	 * @param path - Path to check
	 */
	exists(path: string): boolean;

	/**
	 * Check if a file or directory exists asynchronously.
	 * @param path - Path to check
	 */
	existsAsync(path: string): Promise<boolean>;

	/**
	 * Copy a file.
	 * @param source - Source file path
	 * @param destination - Destination file path
	 */
	copyFile(source: string, destination: string): void;

	/**
	 * Copy a file asynchronously.
	 * @param source - Source file path
	 * @param destination - Destination file path
	 */
	copyFileAsync(source: string, destination: string): Promise<void>;

	/**
	 * Copies the content of the file `source` names, through any links to it, into a new file at `destination`, whose
	 * folder must exist.
	 *
	 * @remarks
	 * A copy-on-write clone where the file system supports one (APFS, btrfs, XFS), which shares the blocks until either
	 * file changes, and a plain copy elsewhere. A link is never written: `destination` is a regular file.
	 */
	cloneFile(source: string, destination: string): void;

	/**
	 * Remove a file or directory synchronously.
	 * @param path - Path to remove
	 */
	remove(path: string): void;

	/**
	 * Remove a file or directory asynchronously.
	 * @param path - Path to remove
	 */
	removeAsync(path: string): Promise<void>;

	/**
	 * Get a hash of a file's contents.
	 * @param path - Path to the file
	 */
	hash(path: string): string;

	/**
	 * Writes the gzip copy of a file to `<path>.gz` when it is worth serving: the file has at least 1024 bytes and the
	 * copy is smaller. Otherwise it removes a `.gz` left at that path.
	 * @param path - Path to the file
	 */
	gzipFile(path: string): void;

	/**
	 * Gzip all files with specified extensions in a directory.
	 * @param path - Directory path
	 * @param extensions - File extensions to gzip (without dot)
	 */
	gzipDir(path: string, extensions: string[]): void;

	/**
	 * Verify that a file exists, throw FileNotFoundError if not.
	 * @param path - Path to verify
	 * @throws FileNotFoundError
	 */
	verifyFileExists(path: string): void;

	/**
	 * Watch files and directories, recursively for directory roots.
	 *
	 * @remarks
	 * Existing entries are indexed before `ready`, but are not reported. A path that does not exist yet is watched
	 * from its nearest existing parent. Rapid native events for one path are coalesced into one change.
	 */
	watch(paths: readonly string[], options: WatchOptions): FileWatcher;
}

/**
 * Error thrown when a file is not found.
 */
export class FileNotFoundError extends Error {
	code = 'ENOENT';
	constructor(path: string) {
		super(`File: ${path} not found`);
		this.name = 'FileNotFoundError';
	}
}
