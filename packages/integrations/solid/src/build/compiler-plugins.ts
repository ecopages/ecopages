import { parseModuleSource } from '@ecopages/core/build';
import { requireAppRuntime, toBrowserImportKey, type IntegrationRuntimeContext } from '@ecopages/core/integration';
import { removeServerOnlyCode } from '@ecopages/core/integration/browser-graph';
import type { EcoBuildPlugin } from '@ecopages/core/integration/build';
import { SCRIPT_EXTENSION, UNREADABLE_LAZY_PREFIX } from '../solid.constants.ts';
import { addLazyModuleIds, findLazyCalls } from './lazy-imports.ts';

export type SolidCompilerPluginOptions = {
	/** Whether Solid owns the file. */
	owns: (filePath: string) => boolean;
	/** MDX extensions owned by Solid, whose loader outputs preserved JSX. */
	mdxExtensions?: readonly string[];
};

const escapeRegex = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function createModuleFilter(basePattern: string, mdxExtensions?: readonly string[]): RegExp {
	if (!mdxExtensions || mdxExtensions.length === 0) return new RegExp(`${basePattern}(?:\\?.*)?$`);
	const extra = mdxExtensions.map(escapeRegex).join('|');
	return new RegExp(`(?:${basePattern}|${extra})(?:\\?.*)?$`);
}

function sourceFile(id: string): string {
	return id.replace(/[?#].*$/, '');
}

/**
 * Rewrites the virtual `.jsx` suffix passed to `@solidjs/compiler` for MDX files back to the real source filename so
 * chained source maps trace back to the `.mdx` file.
 */
function restoreSourceMapFilename(
	map: string | { sources?: string[] } | null | undefined,
	virtualFilename: string,
	filename: string,
): string | { sources?: string[] } | undefined {
	if (!map || virtualFilename === filename) return map ?? undefined;
	if (typeof map === 'string') {
		const parsed = JSON.parse(map) as { sources?: string[] };
		if (Array.isArray(parsed.sources)) {
			parsed.sources = parsed.sources.map((source) => (source === virtualFilename ? filename : source));
		}
		return JSON.stringify(parsed);
	}
	return Array.isArray(map.sources)
		? { ...map, sources: map.sources.map((source) => (source === virtualFilename ? filename : source)) }
		: map;
}

/** Takes the server-only code out of the browser form of Solid modules, before their JSX is compiled. */
export function createServerOnlyCodePlugin({ owns, mdxExtensions }: SolidCompilerPluginOptions): EcoBuildPlugin {
	const filter = createModuleFilter('\\.[jt]sx', mdxExtensions);
	return {
		name: 'ecopages-solid-server-only-code',
		environments: ['browser'],
		setup(build) {
			build.transform({ filter, exclude: /\/node_modules\/|^\0/ }, (code, id) => {
				const file = sourceFile(id);
				if (!owns(file)) return undefined;
				if (SCRIPT_EXTENSION.test(file)) {
					return removeServerOnlyCode(code, file, { clientRootCallees: ['lazy'] });
				}
				const { program, errors } = parseModuleSource(file, code, { lang: 'jsx' });
				const error = errors.find(({ severity }) => severity === 'Error');
				if (error) {
					throw new Error(
						`[ecopages] ${file} does not parse, so its server-only code cannot be removed: ${error.message}\n${error.codeframe ?? ''}`,
					);
				}
				return removeServerOnlyCode(code, file, { program, clientRootCallees: ['lazy'] });
			});
		},
	};
}

/**
 * Tells the server render which module each `lazy` call loads, so it can name its browser file.
 *
 * @remarks
 * A call it cannot read gets the place of the call, which fails a render that would have to hydrate it: see
 * `UNREADABLE_LAZY_PREFIX`.
 */
export function createLazyModuleIdPlugin(
	app: IntegrationRuntimeContext['appConfig'],
	mdxExtensions?: readonly string[],
): EcoBuildPlugin {
	const filter = createModuleFilter('\\.[cm]?[jt]sx?', mdxExtensions);
	return {
		name: 'ecopages-solid-lazy-module-ids',
		environments: ['server'],
		setup(build) {
			build.transform({ filter, exclude: /^\0/, code: 'lazy' }, (code, id) => {
				const file = sourceFile(id);
				return addLazyModuleIds(file, code, (specifier, line) =>
					specifier === undefined
						? `${UNREADABLE_LAZY_PREFIX}${requireAppRuntime(app).sourceKeys.key(file)}:${line}`
						: toBrowserImportKey(app, file, specifier),
				);
			});
		},
	};
}

/** Gives the module of each `lazy` call a browser file the server render can name. */
export function createLazyImportPlugin(mdxExtensions?: readonly string[]): EcoBuildPlugin {
	const filter = createModuleFilter('\\.[cm]?[jt]sx?', mdxExtensions);
	return {
		name: 'ecopages-solid-lazy-imports',
		environments: ['browser'],
		setup(build) {
			build.transform({ filter, exclude: /^\0/, code: 'lazy' }, async (code, id) => {
				for (const { specifier } of findLazyCalls(sourceFile(id), code)) {
					if (specifier !== undefined) await build.exposeImport(specifier);
				}
				return undefined;
			});
		},
	};
}

/**
 * Compiles the JSX of Solid modules, to strings for the server and to DOM calls for the browser.
 *
 * @remarks
 * Both forms are hydratable, so they number the elements alike. The development form of Solid's compiler stays off:
 * it wraps components for tools this package does not ship, and changes nothing hydration needs. `@solidjs/compiler`
 * requires a JS/TS extension on `filename`, so compiled MDX modules pass `${filename}.jsx` and map sources back to
 * `filename`.
 */
export function createSolidCompilerPlugin(
	environment: 'server' | 'browser',
	{ owns, mdxExtensions }: SolidCompilerPluginOptions,
): EcoBuildPlugin {
	const filter = createModuleFilter('\\.[jt]sx', mdxExtensions);
	return {
		name: `ecopages-solid-compiler-${environment}`,
		environments: [environment],
		setup(build) {
			build.transform({ filter, exclude: /\/node_modules\/|^\0/ }, async (code, id) => {
				const filename = sourceFile(id);
				if (!owns(filename)) return undefined;
				const compilerFilename = SCRIPT_EXTENSION.test(filename) ? filename : `${filename}.jsx`;
				const { default: compiler } = await import('@solidjs/compiler');
				try {
					const compiled = compiler.transform(code, {
						filename: compilerFilename,
						generate: environment === 'server' ? 'ssr' : 'dom',
						hydratable: true,
						dev: false,
						sourceMap: true,
					});
					return {
						code: compiled.code,
						map: restoreSourceMapFilename(compiled.map, compilerFilename, filename),
					};
				} catch (error) {
					throw new Error(`[ecopages] Solid's compiler could not read ${filename}: ${String(error)}`, {
						cause: error,
					});
				}
			});
		},
	};
}
