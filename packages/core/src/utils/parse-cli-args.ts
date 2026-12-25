import { parseArgs } from 'node:util';
import { getEcopagesEnv, isEcopagesEnvEnabled, setRuntimeModeForCliCommand } from '../environment.ts';
import { ENTRY_COMMAND_FLAGS, type EntryCommandFlagName } from './entry-command-flags.ts';
import { getRuntimeArgv } from './runtime.ts';

/**
 * The command an app process runs, as the `ecopages` launcher names it in `ECOPAGES_MODE`; see {@link ECOPAGES_MODE_ENV}.
 */
export type EntryMode = 'dev' | 'build' | 'preview' | 'start';

/**
 * The internal environment variable through which the `ecopages` launcher tells the app process its command.
 *
 * @remarks
 * The launcher sets it on the child it spawns, as it pins `ECOPAGES_CONFIG_FILE`. A host program owns its command
 * line, so a `--dev`, `--build` or `--port` of its own never reaches the app's mode.
 */
export const ECOPAGES_MODE_ENV = 'ECOPAGES_MODE';

const ENTRY_MODES: ReadonlySet<string> = new Set<EntryMode>(['dev', 'build', 'preview', 'start']);

/**
 * The command of an app process: the mode the launcher set, and the entry flags it passed.
 * @property preview - Whether to run in preview mode
 * @property build - Whether to run a static build
 * @property start - Whether to start the server
 * @property dev - Whether to run in development mode
 */
export type ReturnParseCliArgs = {
	preview: boolean;
	build: boolean;
	start: boolean;
	dev: boolean;
	serveOnly: boolean;
	keepGoing: boolean;
};

const ENTRY_FLAG_OPTIONS = Object.fromEntries(
	Object.keys(ENTRY_COMMAND_FLAGS).map((name) => [name, { type: 'boolean' }]),
) as Record<EntryCommandFlagName, { type: 'boolean' }>;

/**
 * The mode the launcher set, or `undefined` for a process no launcher started.
 *
 * @throws When the variable names no mode.
 */
export function readEntryMode(environment: NodeJS.ProcessEnv = process.env): EntryMode | undefined {
	const mode = getEcopagesEnv(ECOPAGES_MODE_ENV, environment);
	if (mode === undefined || mode === '') return undefined;
	if (!ENTRY_MODES.has(mode)) {
		throw new Error(`${ECOPAGES_MODE_ENV} is "${mode}"; expected one of ${[...ENTRY_MODES].join(', ')}.`);
	}
	return mode as EntryMode;
}

/**
 * What the process was asked to do: the mode and the entry flags, before any runtime mode is set.
 *
 * @remarks
 * Pure, so {@link parseCliArgs} and the app runtime's default global-script resolution read the same command and
 * cannot disagree on build or serve mode. The mode comes only from {@link ECOPAGES_MODE_ENV}; a process no launcher
 * started is a server, whatever its command line says. The entry flags are read from `argv`, ignoring arguments they
 * do not declare unless `strict` is set; each acts only in the mode the launcher set for it.
 */
export function resolveEntryCommand(
	argv: string[],
	{ environment = process.env, strict = false }: { environment?: NodeJS.ProcessEnv; strict?: boolean } = {},
): ReturnParseCliArgs {
	const { values } = parseArgs({ args: argv, options: ENTRY_FLAG_OPTIONS, allowPositionals: true, strict });
	const mode = readEntryMode(environment);

	return {
		preview: mode === 'preview',
		build: mode === 'build',
		start: mode === undefined || mode === 'start',
		dev: mode === 'dev',
		serveOnly: values['serve-only'] === true || isEcopagesEnvEnabled('ECOPAGES_PREVIEW_SERVE_ONLY', environment),
		keepGoing: values['keep-going'] === true,
	};
}

/**
 * Whether a resolved entry command is a production export: a build, or a preview that is not serve-only.
 */
export function isProductionExport(command: Pick<ReturnParseCliArgs, 'build' | 'preview' | 'serveOnly'>): boolean {
	return command.build || (command.preview && !command.serveOnly);
}

/**
 * Reads the app's command and, under the launcher, sets the runtime mode.
 *
 * @remarks
 * The server can run inside another host process, so a process no launcher started keeps its `NODE_ENV`, and the
 * entry flags ignore unknown options. The Ecopages CLI validates its own arguments before launching the server.
 */
export function parseCliArgs(): ReturnParseCliArgs {
	const parsed = resolveEntryCommand(getRuntimeArgv());
	if (readEntryMode() !== undefined) setRuntimeModeForCliCommand(parsed.dev);
	return parsed;
}
