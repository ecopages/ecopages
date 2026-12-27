import { path } from '@ecopages/file-system/path';
import { parseSync } from 'oxc-parser';
import type { RolldownPlugin } from 'rolldown';
import { walkScopedReferences } from '../browser-graph/scope-walk.ts';
import { findServerOnlyExports, SERVER_ONLY_EXPORT_MARK } from '../browser-graph/server-only-export.ts';
import { fromRolldownModuleId } from './rolldown-module-id.ts';

/** `name: () => local`, by which a namespace object hands on an export that nothing may read. */
function isNamespaceMember(node: any): boolean {
	return (
		node.type === 'Property' &&
		node.value.type === 'ArrowFunctionExpression' &&
		node.value.params.length === 0 &&
		node.value.body.type === 'Identifier'
	);
}

/** The code of a chunk before it is minified, read for the bindings it shares with other chunks. */
class RenderedChunk {
	private readonly fileName: string;
	private readonly body: any[];
	private readNames?: ReadonlySet<string>;

	constructor(fileName: string, code: string) {
		this.fileName = fileName;
		this.body = parseSync(fileName, code, { lang: 'js' }).program.body as any[];
	}

	/** The bindings whose value `removeServerOnlyCode` replaced, by the name of the export. */
	serverOnlyBindings(code: string): { local: string; name: string }[] {
		return this.body
			.filter((statement) => statement.type === 'VariableDeclaration')
			.flatMap((statement) => statement.declarations as any[])
			.flatMap(({ id, init }) => {
				if (init?.type !== 'FunctionExpression') return [];
				const [name] = findServerOnlyExports(code.slice(init.start, init.end));
				return name === undefined ? [] : [{ local: id.name as string, name }];
			});
	}

	/** Whether the code of the chunk reads `local`, other than to export it or to put it in a namespace object. */
	reads(local: string): boolean {
		return (this.readNames ??= this.collectReadNames()).has(local);
	}

	private collectReadNames(): Set<string> {
		const names = new Set<string>();
		for (const statement of this.body) {
			if (statement.type === 'ImportDeclaration' || statement.type.startsWith('Export')) continue;
			walkScopedReferences(statement, { onReference: (name) => names.add(name), onNode: isNamespaceMember });
		}
		return names;
	}

	/** The names under which other chunks can import `local`. */
	exportedNames(local: string): Set<string> {
		return new Set(
			this.body
				.filter((statement) => statement.type === 'ExportNamedDeclaration' && !statement.source)
				.flatMap((statement) => statement.specifiers as any[])
				.filter((specifier) => specifier.local.name === local)
				.map((specifier) => specifier.exported.name as string),
		);
	}

	/** The local names of what the chunk imports from the chunk `fileName` as one of `names`. */
	importedAs(fileName: string, names: ReadonlySet<string>): string[] {
		return this.body
			.filter(
				(statement) =>
					statement.type === 'ImportDeclaration' &&
					path.join(path.dirname(this.fileName), statement.source.value) === fileName,
			)
			.flatMap((statement) => statement.specifiers as any[])
			.filter((specifier) => specifier.type === 'ImportSpecifier' && names.has(specifier.imported.name))
			.map((specifier) => specifier.local.name as string);
	}
}

/**
 * Fails a browser build whose code uses an export that `removeServerOnlyCode` took the code out of.
 *
 * @remarks
 * That transform sees one module, and not always which of its exports the browser uses. The bundler knows it once it
 * has removed what nothing uses, so the chunks are read, before they are minified, for code that still reads such an
 * export. An entry, a dynamic `import()` and a namespace object hand on exports that nothing may read: those say
 * nothing, and the export throws in the browser when it is called.
 */
export function createServerOnlyExportGuardPlugin(): RolldownPlugin {
	const modules = new Map<string, readonly string[]>();
	const rendered = new Map<string, { code: string; imports: readonly string[]; moduleIds: readonly string[] }>();
	return {
		name: 'ecopages-server-only-export-guard',
		transform: {
			order: 'post',
			filter: { code: SERVER_ONLY_EXPORT_MARK },
			handler(code, id) {
				modules.set(id, findServerOnlyExports(code));
				return null;
			},
		},
		renderStart() {
			rendered.clear();
		},
		renderChunk(code, chunk) {
			if (modules.size > 0) {
				rendered.set(chunk.fileName, { code, imports: chunk.imports, moduleIds: chunk.moduleIds });
			}
			return null;
		},
		generateBundle() {
			const chunks = new Map<string, RenderedChunk>();
			const chunkOf = (fileName: string) => {
				let chunk = chunks.get(fileName);
				if (!chunk) chunks.set(fileName, (chunk = new RenderedChunk(fileName, rendered.get(fileName)!.code)));
				return chunk;
			};
			const isRead = (fileName: string, local: string): boolean => {
				if (chunkOf(fileName).reads(local)) return true;
				const names = chunkOf(fileName).exportedNames(local);
				if (names.size === 0) return false;
				return [...rendered].some(
					([importer, { imports }]) =>
						imports.includes(fileName) &&
						chunkOf(importer)
							.importedAs(fileName, names)
							.some((imported) => chunkOf(importer).reads(imported)),
				);
			};
			for (const [fileName, { code, moduleIds }] of rendered) {
				if (!code.includes(SERVER_ONLY_EXPORT_MARK)) continue;
				for (const { local, name } of chunkOf(fileName).serverOnlyBindings(code)) {
					if (!isRead(fileName, local)) continue;
					const owners = moduleIds.filter((id) => modules.get(id)?.includes(name)).map(fromRolldownModuleId);
					this.error(
						`[ecopages] Browser code uses '${name}' of ${owners.join(' or ')}, which needs a server-only import, so the browser build has no code for it. Call it only from server-only Page options such as props, or move what the browser needs into a module without that import.`,
					);
				}
			}
		},
	};
}
