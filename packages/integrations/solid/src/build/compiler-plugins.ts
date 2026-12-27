import { requireAppRuntime, toBrowserImportKey, type IntegrationRuntimeContext } from '@ecopages/core/integration';
import { removeServerOnlyCode } from '@ecopages/core/integration/browser-graph';
import type { EcoBuildPlugin } from '@ecopages/core/integration/build';
import { UNREADABLE_LAZY_PREFIX } from '../solid.constants.ts';
import { addLazyModuleIds, findLazyCalls } from './lazy-imports.ts';

export type SolidCompilerPluginOptions = {
	/** Whether Solid owns the file. */
	owns: (filePath: string) => boolean;
};

/** The modules that can call `lazy`, by their last extension: any that imports it, also a package of the app. */
const SCRIPT_MODULE = { filter: /\.[cm]?[jt]sx?(?:\?.*)?$/, exclude: /^\0/ };

/** JSX modules, by their last extension: the extensions of the Integration are the app's to choose. */
const JSX_MODULE = { filter: /\.[jt]sx(?:\?.*)?$/, exclude: /\/node_modules\/|^\0/ };

function sourceFile(id: string): string {
	return id.replace(/[?#].*$/, '');
}

/** Takes the server-only code out of the browser form of Solid modules, before their JSX is compiled. */
export function createServerOnlyCodePlugin({ owns }: SolidCompilerPluginOptions): EcoBuildPlugin {
	return {
		name: 'ecopages-solid-server-only-code',
		environments: ['browser'],
		setup(build) {
			build.transform({ ...JSX_MODULE }, (code, id) => {
				const file = sourceFile(id);
				return owns(file) ? removeServerOnlyCode(code, file, { clientRootCallees: ['lazy'] }) : undefined;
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
export function createLazyModuleIdPlugin(app: IntegrationRuntimeContext['appConfig']): EcoBuildPlugin {
	return {
		name: 'ecopages-solid-lazy-module-ids',
		environments: ['server'],
		setup(build) {
			build.transform({ ...SCRIPT_MODULE }, (code, id) => {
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
export function createLazyImportPlugin(): EcoBuildPlugin {
	return {
		name: 'ecopages-solid-lazy-imports',
		environments: ['browser'],
		setup(build) {
			build.transform({ ...SCRIPT_MODULE }, async (code, id) => {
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
 * it wraps components for tools this package does not ship, and changes nothing hydration needs.
 */
export function createSolidCompilerPlugin(
	environment: 'server' | 'browser',
	{ owns }: SolidCompilerPluginOptions,
): EcoBuildPlugin {
	return {
		name: `ecopages-solid-compiler-${environment}`,
		environments: [environment],
		setup(build) {
			build.transform({ ...JSX_MODULE }, async (code, id) => {
				const filename = sourceFile(id);
				if (!owns(filename)) return undefined;
				const { default: compiler } = await import('@solidjs/compiler');
				try {
					const compiled = compiler.transform(code, {
						filename,
						generate: environment === 'server' ? 'ssr' : 'dom',
						hydratable: true,
						dev: false,
						sourceMap: true,
					});
					return { code: compiled.code, map: compiled.map ?? undefined };
				} catch (error) {
					throw new Error(`[ecopages] Solid's compiler could not read ${filename}: ${String(error)}`, {
						cause: error,
					});
				}
			});
		},
	};
}
