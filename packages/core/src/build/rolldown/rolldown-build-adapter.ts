/**
 * Bundler-backed build adapter.
 *
 * @remarks
 * Implements {@link BuildAdapter} on top of Rolldown. This is the
 * default adapter installed by config finalization and the adapter that
 * issues real builds in production.
 *
 * Each `build()` creates a fresh `rolldown()` bundler.
 */

import { createRequire } from 'node:module';
import { path } from '@ecopages/file-system/path';
import { rolldown } from 'rolldown';

import type { BuildAdapter, BuildLog, BuildOptions, BuildResult, BuildSuccess } from '../build-adapter.ts';
import {
	buildResultFromRolldownOutput,
	resolveRolldownOptions,
	toBuildLog,
	toBuildLogs,
} from './rolldown-adapter-helpers.ts';
import { createEntryModuleClosuresPlugin } from './entry-module-closures.ts';
import type { BuildDependencyGraph } from '../build-adapter.ts';
import { createBuildModuleRecords } from './rolldown-plugin-bridge.ts';

const moduleRequire = createRequire(import.meta.url);

/** Runs Rolldown's module graph, resolve, load and transform hooks without linking or emitting a bundle. */
export async function scanRolldownBuild(options: BuildOptions): Promise<void> {
	const { scan } = await import('rolldown/experimental');
	const contextRoot = path.resolve(options.root ?? path.cwd());
	const outdir = path.resolve(options.outdir ?? 'dist/client/assets');
	const { inputOptions } = await resolveRolldownOptions(
		options,
		contextRoot,
		outdir,
		new Map(),
		createBuildModuleRecords(),
	);
	await scan(inputOptions);
}

export class RolldownBuildAdapter implements BuildAdapter {
	/** Per-adapter require cache, keyed on resolved context root. */
	private readonly appRootRequireCache = new Map<string, NodeJS.Require>();

	/**
	 * Issues one build. Creates a fresh `rolldown()` bundler per call.
	 *
	 * @remarks
	 * Warnings are collected on the result and still printed by Rolldown's default handler. Rolldown
	 * reports them only once a build completes, so a failed build has none.
	 */
	async buildOrThrow(options: BuildOptions, records = createBuildModuleRecords()): Promise<BuildSuccess> {
		if (options.environment !== 'server' && options.environment !== 'browser') {
			throw new Error('Build requests require environment: "server" or "browser".');
		}
		const contextRoot = options.root ? path.resolve(options.root) : path.cwd();
		const outdir = path.resolve(options.outdir ?? 'dist/client/assets');

		const { inputOptions, outputOptions } = await resolveRolldownOptions(
			options,
			contextRoot,
			outdir,
			this.appRootRequireCache,
			records,
		);

		const dependencyGraph: BuildDependencyGraph = { entrypoints: {}, commonJsEntrypoints: [], pluginModules: {} };
		inputOptions.plugins = [
			inputOptions.plugins,
			createEntryModuleClosuresPlugin(dependencyGraph, contextRoot, records),
		];
		const warnings: BuildLog[] = [];
		const bundle = await rolldown({
			...inputOptions,
			onLog: (level, log, defaultHandler) => {
				if (level === 'warn') {
					warnings.push(toBuildLog(log));
				}
				defaultHandler(level, log);
			},
		});
		try {
			const output =
				options.writeToDisk === false
					? await bundle.generate(outputOptions)
					: await bundle.write(outputOptions);

			return {
				...buildResultFromRolldownOutput(
					output,
					outdir,
					contextRoot,
					dependencyGraph,
					options.entrypoints,
					options.naming,
					options.writeToDisk === false,
					records.exposed.imports,
				),
				warnings,
			};
		} finally {
			await bundle.close();
		}
	}

	async build(options: BuildOptions): Promise<BuildResult> {
		const records = createBuildModuleRecords();
		try {
			return await this.buildOrThrow(options, records);
		} catch (error) {
			return {
				success: false,
				logs: toBuildLogs(error),
				watchFiles: [...new Set([...records.watchFiles.values()].flatMap((files) => [...files]))],
			};
		}
	}

	resolve(importPath: string, rootDir: string): string {
		return path.fromNative(moduleRequire.resolve(importPath, { paths: [rootDir] }));
	}
}

export function createRolldownBuildAdapter(): BuildAdapter {
	return new RolldownBuildAdapter();
}
