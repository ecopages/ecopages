import { fileSystem } from '@ecopages/file-system';

/** The documents React compiles to components, such as MDX. */
export type Documents = {
	/** Whether `file` is one. */
	has(file: string): boolean;
	/** The script `file` compiles to. */
	compile(file: string): Promise<string>;
};

/**
 * A module as script: its source, and the name of a file that tells a parser its language.
 *
 * @remarks
 * A document is read as what it compiles to, since a plugin of its compiler may add an import or a syntax of its own.
 */
export type Script = { name: string; source: string; isCompiled: boolean };

/**
 * Reads `file` as script.
 *
 * @throws With the name of a document that does not compile, since the build reports the module that imports it.
 */
export async function readScript(file: string, documents: Documents): Promise<Script> {
	if (!documents.has(file)) return { name: file, source: fileSystem.readFileSync(file), isCompiled: false };
	try {
		return { name: `${file}.jsx`, source: await documents.compile(file), isCompiled: true };
	} catch (error) {
		throw new Error(`${file} does not compile: ${error instanceof Error ? error.message : String(error)}`, {
			cause: error,
		});
	}
}
