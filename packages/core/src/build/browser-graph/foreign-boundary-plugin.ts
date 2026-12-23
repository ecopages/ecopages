import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { escapeRegExp } from '../../utils/regex-escaping.ts';
import type { EcoBuildPlugin, EcoBuildPluginBuilder } from '../contracts/build-types.ts';
import { readModuleVariant } from '../module-variant.ts';
import { rewriteForeignImports, type ForeignBoundaryRewriteOptions } from './foreign-boundary-rewrite.ts';
import { foreignBoundaryVariant, foreignStubScheme } from './foreign-boundary.ts';
import { createForeignStubSource, fromForeignStubSpecifier } from './foreign-module.ts';

/** Which modules of a build are in an Integration's browser graph. */
export type ForeignBoundaryGraph = {
	/** Whether the graph alone uses `filePath`, so the module's own imports can be rewritten. */
	owns(filePath: string): boolean;
	/** See {@link ForeignBoundaryRewriteOptions.isSharedFile}. */
	shares(filePath: string): boolean;
};

export type ForeignBoundaryPluginOptions = Pick<
	ForeignBoundaryRewriteOptions,
	'boundary' | 'projectRoot' | 'isForeignFile' | 'foreignModuleOf'
> & {
	/** The Integration's graph in the build of `build`; called for each module the plugin transforms. */
	graphOf(build: EcoBuildPluginBuilder): ForeignBoundaryGraph;
};

/**
 * Creates the build plugin that gives an Integration's browser modules the boundary of every Eco Component another
 * Integration owns, in the production bundle and the development transform alike.
 *
 * @remarks
 * It rewrites the imports of foreign-owned Components in a module's source after it loads, so MDX, which
 * compiles to such imports, is covered too. A module that imports none is left untouched.
 *
 * A module has one compiled form per id, so a module that another graph also uses and that imports a foreign
 * Component gets two: this graph imports it under the id `<path>?eco-variant=<integration>-boundary`, which this
 * plugin loads and rewrites, and the other graph keeps the plain id, which it leaves alone. The variant's own imports
 * follow the same rule.
 *
 * The stub module of a foreign file has a virtual id behind `\0`, which no other plugin loads or transforms and which
 * names no path of the machine that built it.
 */
export function createForeignBoundaryPlugin(options: ForeignBoundaryPluginOptions): EcoBuildPlugin {
	const { boundary, projectRoot, isForeignFile, foreignModuleOf } = options;
	const { integration } = boundary;
	const scheme = escapeRegExp(foreignStubScheme(integration));
	const variant = foreignBoundaryVariant(integration);
	return {
		name: `ecopages-${integration}-foreign-boundary`,
		environments: ['browser'],
		setup(build) {
			if (foreignModuleOf) {
				build.onResolve({ filter: new RegExp(`^${scheme}`) }, (args) => ({ path: `\0${args.path}` }));
				build.onLoad({ filter: new RegExp(`^\0${scheme}`) }, (loaded) => {
					const filePath = fromForeignStubSpecifier(integration, projectRoot, loaded.path.slice(1));
					build.addWatchFile(filePath);
					const module = foreignModuleOf(filePath);
					if (!module)
						throw new Error(
							`[ecopages] ${filePath} is no longer a module ${integration} can name by identity.`,
						);
					return { contents: createForeignStubSource(module, boundary.module), loader: 'js' };
				});
			}
			build.onLoad(
				{ filter: new RegExp(`\\?eco-variant=${variant}$`), exclude: /^\0|\/node_modules\// },
				(loaded) => {
					const filePath = stripQuery(loaded.path);
					build.addWatchFile(filePath);
					return {
						contents: fileSystem.readFileSync(filePath),
						loader: path.extname(filePath).slice(1) as 'ts' | 'tsx' | 'js' | 'jsx',
					};
				},
			);
			build.transform({ filter: /\.(?:[cm]?[jt]sx?|mdx?)$/, exclude: /^\0|\/node_modules\// }, (code, id) => {
				const filePath = stripQuery(id);
				if (isForeignFile(filePath)) return undefined;
				const graph = options.graphOf(build);
				const compiledFor = readModuleVariant(id);
				if (compiledFor === undefined ? !graph.owns(filePath) : compiledFor !== variant) return undefined;
				return rewriteForeignImports(code, filePath, {
					boundary,
					projectRoot,
					isForeignFile,
					foreignModuleOf,
					watchFile: (file) => build.addWatchFile(file),
					isSharedFile: (file) => graph.shares(file),
				});
			});
		},
	};
}

function stripQuery(id: string): string {
	return id.replace(/[?#].*$/, '');
}
