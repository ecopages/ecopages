/**
 * The process of one TypeScript project with an `eco.config.ts`, which the content mapper (`main.ts`) starts in the
 * project's folder. It types each CSS Module from the class map of the app's own stylesheet Processor.
 *
 * @module
 */
import { createHash, randomUUID } from 'node:crypto';
import { parseEnv } from 'node:util';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import {
	configGraphCacheDir,
	loadConfigGraph,
	removeStaleConfigGraphs,
} from '../adapters/shared/runtime/server-graph-command.ts';
import { applyStylesheetProcessors } from '../assets/asset-processing-service/processors/stylesheet/stylesheet-processor-pipeline.ts';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import { DEFAULT_ECO_CONFIG_FILENAME, resolveEcoConfigPath } from '../config/resolve-eco-config-path.ts';
import { getDevEnvFileNames } from '../dev/development-restart.ts';
import { findStylesheetProcessor, getStylesheetKinds } from '../plugins/stylesheet-kinds.ts';
import { isPathInside } from '../utils/path-containment.ts';
import { LOOSE_CSS_MODULE, type MappedStylesheet, toCssModuleSource } from './css-module-source.ts';
import type { OpenProjectResult, ProjectRequest, ProjectResponse, TransformResult } from './protocol.ts';

const CONFIG_FAILED = 1;
const STYLESHEET_FAILED = 2;

let app: EcoPagesAppConfig | undefined;

/** The last module of each stylesheet that compiled, which keeps its names typed while an edit leaves it invalid. */
const lastCompiled = new Map<string, MappedStylesheet>();

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Gives the config the environment `ecopages types` runs it with: the `.env` files, below what is set already. */
function loadEnvFiles(envFiles: readonly string[]): void {
	const values = Object.assign({}, ...envFiles.map((file) => parseEnv(fileSystem.readFileSync(file))));
	for (const [name, value] of Object.entries<string>(values)) process.env[name] ??= value;
}

/**
 * Loads the app's config, without setting its Processors up: `transformStylesheet` needs only their context.
 *
 * @remarks
 * The identity covers the content of every file the config read, so TypeScript drops the modules it cached when one of
 * them changes.
 */
async function openProject(): Promise<OpenProjectResult> {
	const sourceConfig = resolveEcoConfigPath({ required: false });
	const envFiles = getDevEnvFileNames().map((name) => path.resolve(path.cwd(), name));
	const watchedFiles = new Set([sourceConfig ?? path.resolve(path.cwd(), DEFAULT_ECO_CONFIG_FILENAME), ...envFiles]);
	const optionDiagnostics: OpenProjectResult['optionDiagnostics'] = [];
	const fail = (messageText: string) => optionDiagnostics.push({ path: [], messageText, code: CONFIG_FAILED });

	if (sourceConfig) {
		const cacheDir = configGraphCacheDir(path.dirname(sourceConfig));
		removeStaleConfigGraphs(cacheDir);
		const graphDir = path.join(cacheDir, `${process.pid}-${randomUUID()}`);
		process.once('exit', () => fileSystem.remove(graphDir));
		try {
			loadEnvFiles(envFiles.filter((file) => fileSystem.exists(file)));
			const config = await loadConfigGraph(sourceConfig, graphDir, 'activation');
			for (const processor of config.processors.values()) processor.setContext(config);
			for (const file of config.absolutePaths.configModuleFiles) watchedFiles.add(file);
			app = config;
		} catch (error) {
			fail(
				`CSS Modules are not typed, because ${path.basename(sourceConfig)} failed to load: ${messageOf(error)}`,
			);
		}
	} else {
		fail(`CSS Modules are not typed, because there is no ${DEFAULT_ECO_CONFIG_FILENAME} beside the tsconfig.json.`);
	}

	const identity = createHash('sha256');
	for (const file of watchedFiles) {
		identity.update(`${file}\0`);
		if (fileSystem.exists(file)) identity.update(fileSystem.readFileSync(file));
	}
	return { configIdentity: identity.digest('hex'), watchedFiles: [...watchedFiles], optionDiagnostics };
}

/** Whether the app's Processor scopes `file`; a copy in `public` or in the build output is not a source. */
function isAppCssModule(config: EcoPagesAppConfig, file: string): boolean {
	const { publicDir, distDir, workDir } = config.absolutePaths;
	const kinds = getStylesheetKinds(config);
	return (
		kinds.scopesCssModules &&
		kinds.isCssModule(file) &&
		(findStylesheetProcessor(config.processors.values())?.canProcessAsset('stylesheet', file) ?? false) &&
		![publicDir, distDir, workDir].some((dir) => isPathInside(file, dir))
	);
}

/** The error of a stylesheet at the position its message names, as in `card.module.css:3:1 Unexpected token`. */
function toDiagnostic(error: unknown, file: string, css: string): TransformResult['diagnostics'][number] {
	const message = messageOf(error);
	const at = message.startsWith(`${file}:`) ? /^:(\d+):(\d+):? */u.exec(message.slice(file.length)) : null;
	if (!at) return { messageText: message, start: 0, length: 0, code: STYLESHEET_FAILED };
	const lineStart = css
		.split('\n')
		.slice(0, Number(at[1]) - 1)
		.reduce((offset, line) => offset + line.length + 1, 0);
	const start = Math.min(lineStart + Math.max(Number(at[2]) - 1, 0), css.length);
	return { messageText: message.slice(file.length + at[0].length), start, length: 0, code: STYLESHEET_FAILED };
}

/**
 * Types one CSS Module.
 *
 * @remarks
 * An invalid stylesheet is a diagnostic, never a failed request: TypeScript turns a mapper off after five of those, and
 * half-typed CSS is normal in an editor.
 */
async function transform(fileName: string, content: string): Promise<TransformResult> {
	const module = (mapped: MappedStylesheet, diagnostics: TransformResult['diagnostics'] = []): TransformResult => ({
		...mapped,
		extension: '.ts',
		diagnostics,
	});
	if (!app || !isAppCssModule(app, fileName)) return module(LOOSE_CSS_MODULE);
	try {
		const { exports } = await applyStylesheetProcessors(app, content, fileName);
		const compiled = toCssModuleSource(content, exports ?? {});
		lastCompiled.set(fileName, compiled);
		return module(compiled);
	} catch (error) {
		const { text } = lastCompiled.get(fileName) ?? LOOSE_CSS_MODULE;
		return module({ text, mappings: [] }, [toDiagnostic(error, fileName, content)]);
	}
}

process.on('message', (request: ProjectRequest) => {
	const answer = request.method === 'openProject' ? openProject() : transform(request.fileName, request.content);
	answer.then(
		(result) => process.send?.({ id: request.id, result } satisfies ProjectResponse),
		(error: unknown) => process.send?.({ id: request.id, error: messageOf(error) } satisfies ProjectResponse),
	);
});
process.on('disconnect', () => process.exit());
