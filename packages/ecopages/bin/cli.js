#!/usr/bin/env node

import { spawn } from 'node:child_process';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { parseArgs } from 'node:util';
import { Logger } from '@ecopages/logger';
import {
	createLaunchPlan,
	createServerGraphLaunchPlan,
	isPreviewServeOnly,
	resolveEcoConfigFilePath,
} from './launch-plan.js';
import {
	ECOPAGES_DEV_RESTART_EXIT_CODE,
	ECOPAGES_DEV_RESTART_REASON_ENV,
	ENTRY_COMMAND_FLAGS,
	getEntryCommandFlagNames,
	isEcopagesEnvEnabled,
	resolveDevelopmentRecoveryWatch,
	resolveEnvServeAddress,
} from '@ecopages/core/cli';
import { fileSystem } from '@ecopages/file-system';
import { withBrandBanner } from './brand.js';
import { serveDevStartError } from './dev-start-error-server.js';
import { getUnsupportedNodeMessage } from './node-version.js';

const logger = new Logger('[ecopages:cli]', { debug: isEcopagesEnvEnabled('ECOPAGES_LOGGER_DEBUG') });

const pkg = JSON.parse(fileSystem.readFileSync(path.fromFileUrl(new URL('../package.json', import.meta.url))));

const sharedServerOptionDefinitions = {
	port: {
		type: 'string',
		short: 'p',
	},
	hostname: {
		type: 'string',
		short: 'n',
	},
	'base-url': {
		type: 'string',
		short: 'b',
	},
	debug: {
		type: 'boolean',
		short: 'd',
	},
	runtime: {
		type: 'string',
	},
	'entry-file': {
		type: 'string',
		short: 'e',
	},
	config: {
		type: 'string',
		short: 'c',
	},
	help: {
		type: 'boolean',
		short: 'h',
	},
};

function getMainHelpText() {
	return [
		'Usage: ecopages <command> [options]',
		'',
		'Commands:',
		'  init [dir]              Initialize a new project from a template',
		'  dev                     Start the development server',
		'  dev:watch               Start the development server and restart it on every server change',
		'  build                   Build the project for production',
		'  start                   Start the production server from the build output',
		'  preview                 Build the project, then serve it locally',
		'  types                   Write the types tsc needs, then exit',
		'',
		'Global options:',
		'  -e, --entry-file <file> Entry file (default: app.ts)',
		'  -c, --config <file>     Ecopages config file (default: eco.config.ts)',
		'  -h, --help              Show help',
		'  --version               Show version',
	].join('\n');
}

const SHARED_SERVER_OPTION_HELP = {
	port: '  -p, --port <port>                       Override ECOPAGES_PORT',
	hostname: '  -n, --hostname <hostname>               Override ECOPAGES_HOSTNAME',
	'base-url': '  -b, --base-url <baseUrl>                Override ECOPAGES_BASE_URL',
	debug: '  -d, --debug                             Enable debug logging',
	runtime: '      --runtime <runtime>                 Force bun or node',
	'entry-file': '  -e, --entry-file <file>                 Entry file (default: app.ts)',
	config: '  -c, --config <file>                     Ecopages config file (default: eco.config.ts)',
};

function getServerCommandHelpText(commandName, description, extraOptionLines = [], ignoredOptions = []) {
	return [
		`Usage: ecopages ${commandName} [options]`,
		'',
		description,
		'',
		'Options:',
		...Object.entries(SHARED_SERVER_OPTION_HELP)
			.filter(([option]) => !ignoredOptions.includes(option))
			.map(([, line]) => line),
		...extraOptionLines,
		'  -h, --help                              Show help',
	].join('\n');
}

function parseCommandArguments(rawArgs, options) {
	return parseArgs({
		args: rawArgs,
		options,
		allowPositionals: true,
		strict: true,
	});
}

function parseServerCommandArgs(rawArgs, definition) {
	const commandName = definition.name;
	const valueOptions = definition.valueOptions ?? {};
	const entryFlagNames = getEntryCommandFlagNames(commandName);
	const { values, positionals } = parseCommandArguments(rawArgs, {
		...sharedServerOptionDefinitions,
		...Object.fromEntries(Object.keys(valueOptions).map((option) => [option, { type: 'string' }])),
		...Object.fromEntries(entryFlagNames.map((flag) => [flag, { type: 'boolean' }])),
	});

	if (values.help) {
		console.log(
			getServerCommandHelpText(
				commandName,
				definition.description,
				[
					...Object.values(valueOptions),
					...entryFlagNames.map((flag) => `      --${flag.padEnd(33)}${ENTRY_COMMAND_FLAGS[flag].help}`),
				],
				[...(definition.ignoredOptions ?? []), ...Object.keys(definition.rejectedOptions ?? {})],
			),
		);
		return { help: true };
	}

	for (const [option, message] of Object.entries(definition.rejectedOptions ?? {})) {
		if (values[option] !== undefined) throw new Error(message);
	}

	if (positionals.length > 0) {
		throw new Error(
			`Positional entry file arguments are not supported for \`${commandName}\`. Use --entry-file <file> instead.`,
		);
	}

	const entry = values['entry-file'] ?? 'app.ts';

	return {
		entry,
		entryFlags: entryFlagNames.filter((flag) => values[flag]),
		options: {
			port: values.port,
			hostname: values.hostname,
			baseUrl: values['base-url'],
			debug: values.debug,
			runtime: values.runtime,
			configFile: values.config,
			distDir: values['dist-dir'],
		},
	};
}

/**
 * Signals the supervisor forwards to the child it runs.
 *
 * @remarks
 * Without a handler, a signal ends the supervisor and leaves the child running as an orphan that keeps its
 * port. Forwarding lets the child shut down first, and the supervisor exits from the child's `exit` event.
 */
const FORWARDED_SIGNALS = ['SIGTERM', 'SIGINT'];

/**
 * Exit code for a child that a signal terminated.
 *
 * @remarks
 * Node reports such a child with a null exit code, which `process.exit(code || 0)` turned into success, so a
 * build killed by the OOM killer (SIGKILL) looked like it had passed. Shells report the same case as 128 plus
 * the signal number, and so does this.
 */
function getSignalExitCode(signal) {
	return 128 + (os.constants.signals[signal] ?? 0);
}

/**
 * The exit code of a Windows process that a console Ctrl-C ended (`STATUS_CONTROL_C_EXIT`).
 *
 * @remarks
 * Windows sends console Ctrl-C to every process on the console, so the dev child can exit with this code before
 * the supervisor's own SIGINT listener runs and records that the session is stopping.
 */
const WINDOWS_CTRL_C_EXIT_CODE = 3_221_225_786;

/** How much of a dev child's stderr the supervisor keeps for the error page, in characters. */
const DEV_ERROR_OUTPUT_LIMIT = 16_000;

/**
 * Writes a dev child's stderr through to the supervisor's and keeps its tail for the error page.
 *
 * @remarks
 * The child's stderr is paused while the supervisor's stderr is not taking more, such as a slow `| tee`, so the
 * output never piles up in the supervisor. {@link runLaunchPlan} acts when the child exits, which can be before this
 * stream has closed, so the error page calls the returned function on each request and shows the lines that arrived
 * since. One case stays lossy: Node writes to a pipe asynchronously on macOS, so a child that writes more than the
 * pipe buffer (64 KiB) and then calls `process.exit` loses the rest in the child itself, before the supervisor can
 * read it. An uncaught error is written synchronously and is not affected.
 * @returns {() => string} Reads the tail kept so far.
 */
function mirrorErrorOutput(stream) {
	let output = '';
	stream.setEncoding('utf8');
	stream.on('data', (chunk) => {
		output = `${output}${chunk}`.slice(-DEV_ERROR_OUTPUT_LIMIT);
	});
	stream.pipe(process.stderr, { end: false });
	return () => output;
}

/** The `FORCE_COLOR` level for each color depth `getColorDepth` reports. */
const FORCE_COLOR_LEVELS = { 4: '1', 8: '2', 24: '3' };

/**
 * The environment of a dev child with the colors of the terminal its piped stderr leaves.
 *
 * @remarks
 * A piped stderr is not a TTY, so Node and Bun would print the child's errors without colors. `FORCE_COLOR` keeps
 * the depth of the supervisor's terminal, and applies to the child's stdout too. An environment that sets
 * `FORCE_COLOR` or `NO_COLOR` keeps it, and a supervisor whose own stderr is not a terminal adds nothing.
 */
function withTerminalColors(env) {
	if (!process.stderr.isTTY || env.FORCE_COLOR !== undefined || env.NO_COLOR !== undefined) return env;
	const level = FORCE_COLOR_LEVELS[process.stderr.getColorDepth(env)];
	return level ? { ...env, FORCE_COLOR: level } : env;
}

/**
 * Spawns the launch plan's process and exits with its status.
 *
 * @remarks
 * A dev child's restart or failure is handled as soon as it exits, whatever still holds its stderr open, such as a
 * process the child started: the error page reads the stderr kept so far when it answers. Ending the session waits
 * for the child's stdio to close as well, so its last stderr lines reach the terminal first.
 * `options.dev` supervises a dev child instead: exit code 100 calls `dev.onRestart`, and another non-zero code calls
 * `dev.onFailure` with what the child wrote to stderr, so the session can wait for a fix. A child that exits after
 * the supervisor forwarded it SIGINT or SIGTERM, or after a Windows console Ctrl-C, ends the session with its
 * status whatever the code, since a graceful shutdown often exits non-zero, such as 130 after SIGINT. A dev child's stderr is
 * piped through the supervisor for that; every other stream, and every other command, stays attached to the
 * terminal.
 * @param {object} launchPlan - From `createLaunchPlan` or `createServerGraphLaunchPlan`.
 * @param {{ dev?: { onRestart: () => void, onFailure: (failure: { exitCode: number, readOutput: () => string }) => void } }} [options]
 */
function runLaunchPlan(launchPlan, options = {}) {
	if (Object.keys(launchPlan.envOverrides).length > 0) {
		logger.debug(`Environment overrides: ${JSON.stringify(launchPlan.envOverrides)}`);
	}

	logger.debug(`Runtime: ${launchPlan.runtime}`);
	logger.debug(`Running: ${launchPlan.command} ${launchPlan.commandArgs.join(' ')}`);

	const child = spawn(launchPlan.command, launchPlan.commandArgs, {
		stdio: options.dev ? ['inherit', 'inherit', 'pipe'] : 'inherit',
		env: options.dev ? withTerminalColors(launchPlan.env) : launchPlan.env,
	});
	const readErrorOutput = options.dev ? mirrorErrorOutput(child.stderr) : undefined;

	let stopping = false;
	const forwardSignal = (signal) => {
		stopping = true;
		child.kill(signal);
	};
	for (const signal of FORWARDED_SIGNALS) {
		process.on(signal, forwardSignal);
	}

	child.on('error', (error) => {
		if (launchPlan.entryDir) fileSystem.remove(launchPlan.entryDir);
		if (error && error.code === 'ENOENT') {
			const hint =
				launchPlan.runtime === 'bun'
					? 'Install Bun from https://bun.sh to continue.'
					: 'Reinstall Node.js or run with --runtime bun if this app needs the Bun runtime.';
			logger.error(`Command not found: ${launchPlan.command}. ${hint}`);
			process.exit(1);
		}

		logger.error(`Failed to run command: ${error.message}`);
		process.exit(1);
	});

	child.on('exit', (code, signal) => {
		for (const signal of FORWARDED_SIGNALS) {
			process.off(signal, forwardSignal);
		}
		if (launchPlan.entryDir) fileSystem.remove(launchPlan.entryDir);

		const supervising = options.dev && !stopping && code !== WINDOWS_CTRL_C_EXIT_CODE;
		if (supervising && code === ECOPAGES_DEV_RESTART_EXIT_CODE) {
			options.dev.onRestart();
			return;
		}

		if (supervising && code) {
			logger.error(`The development server exited with code ${code}.`);
			options.dev.onFailure({ exitCode: code, readOutput: readErrorOutput });
			return;
		}

		const exitCode = signal ? getSignalExitCode(signal) : code || 0;
		if (!readErrorOutput) process.exit(exitCode);
		child.on('close', () => process.exit(exitCode));
	});
}

/**
 * Runs `ecopages preview`: the build and the server in one process, or only the server for `--serve-only`.
 *
 * @remarks
 * Without `--serve-only` the app builds `<distDir>` from the server graph it emitted and then serves the static
 * export, as preview always has, from the same graph and core. With it, an existing build is served the way
 * `ecopages start` serves it.
 */
async function runPreviewCommand(args, options, entryFile) {
	if (isPreviewServeOnly(args, options)) {
		runLaunchPlan(await createLaunchPlan(['--serve-only'], options, entryFile, 'preview'));
		return;
	}
	runLaunchPlan(createServerGraphLaunchPlan(args, options, entryFile));
}

/**
 * Watches the project for the change that relaunches a dev child after an error.
 *
 * @remarks
 * A dev child that exits with an error keeps the supervisor alive until the next change in the project or a linked
 * workspace package, so an error in the config, `app.ts` or a file they import does not end the dev session. For a
 * restarted or relaunched child the watch starts before the child, so a fix saved while it was loading relaunches at
 * once; the first child starts without one, which the watch would only delay. Its watch starts once it has failed,
 * with `modifiedSince` set then, so a fix saved before the watch has indexed the project still counts. A fix saved
 * while the first child was still failing, after it had read the file, waits for the next save.
 * @param {string} rootDir - Project root, the directory of the resolved config
 * @param {number} [modifiedSince] - Counts the files modified since this time, in milliseconds since the epoch, as changed.
 */
async function watchProjectForRestart(rootDir, modifiedSince) {
	const { paths, ignored } = resolveDevelopmentRecoveryWatch(rootDir);
	let changed = false;
	let onNextChange;
	const watcher = fileSystem.watch(paths, {
		ignored,
		modifiedSince,
		onChange: () => {
			changed = true;
			onNextChange?.();
		},
		onError: (error) => {
			logger.error('Cannot watch the project for the next restart', error);
			process.exit(1);
		},
	});
	await watcher.ready;

	return {
		close: () => watcher.close(),
		/** Calls `relaunch` once: now if the project changed since the watch started, otherwise on the next change. */
		relaunchOnChange(relaunch) {
			const run = () => {
				onNextChange = undefined;
				void watcher.close();
				relaunch();
			};
			if (changed) {
				logger.info('The project changed since the dev server started. Restarting...');
				run();
				return;
			}
			logger.info('Waiting for a change in the project to restart.');
			onNextChange = run;
		},
	};
}

/**
 * Launch the entry file via the detected or forced runtime. Node and Bun get the same
 * entry file and arguments.
 * @param {string[]} args - Arguments to pass to the entry file
 * @param {object} options - CLI options (watch, runtime, port, hostname, etc.)
 * @param {string} entryFile - Entry file to run
 */
async function runEntryCommand(args, options = {}, entryFile = 'app.ts', launchMode = 'start') {
	const requiresBuiltBundle = launchMode === 'start';

	if (!requiresBuiltBundle && !fileSystem.exists(entryFile)) {
		logger.error(`Error: Entry file "${entryFile}" not found in the current directory.`);
		process.exit(1);
	}

	if (launchMode === 'build') {
		runLaunchPlan(createServerGraphLaunchPlan(args, options, entryFile));
		return;
	}
	if (launchMode === 'preview') {
		await runPreviewCommand(args, options, entryFile);
		return;
	}
	if (launchMode === 'dev') {
		await superviseDevServer(args, options, entryFile);
		return;
	}

	runLaunchPlan(await createLaunchPlan(args, options, entryFile, launchMode));
}

/**
 * Runs `ecopages dev`: the app in a child the supervisor relaunches after a restart request or a fixed error.
 *
 * @remarks
 * Each child is launched as `ecopages build` is ({@link createServerGraphLaunchPlan}): its preload builds the config
 * graph and the dev server graph, and the runtime runs the graph's `app.mjs`, with no loader.
 *
 * @param {string[]} args - Arguments for the app entry.
 * @param {object} options - CLI options.
 * @param {string} entryFile - Entry file to run.
 */
async function superviseDevServer(args, options, entryFile) {
	const projectRoot = () => path.dirname(resolveEcoConfigFilePath(options) ?? path.resolve('eco.config.ts'));

	/**
	 * Launches a dev child: the first one without a reason, and every later one with the reason its startup log names.
	 *
	 * @remarks
	 * A child, or its launch plan, that fails leaves the session waiting for a fix ({@link waitForFix}).
	 */
	const launchChild = async (restartReason) => {
		const recoveryWatch = restartReason ? await watchProjectForRestart(projectRoot()) : undefined;
		let launchPlan;
		try {
			launchPlan = createServerGraphLaunchPlan(args, options, entryFile);
		} catch (error) {
			logger.error(error instanceof Error ? error.message : String(error));
			await waitForFix(recoveryWatch);
			return;
		}

		if (restartReason) {
			launchPlan.env[ECOPAGES_DEV_RESTART_REASON_ENV] = restartReason;
			launchPlan.envOverrides[ECOPAGES_DEV_RESTART_REASON_ENV] = restartReason;
		}

		runLaunchPlan(launchPlan, {
			dev: {
				onRestart: () => {
					void recoveryWatch?.close();
					void launchChild('a change the running server cannot apply');
				},
				onFailure: (failure) =>
					void waitForFix(recoveryWatch, {
						...failure,
						...resolveEnvServeAddress(launchPlan.env),
						baseUrl: launchPlan.env.ECOPAGES_BASE_URL,
					}),
			},
		});
	};

	/**
	 * Keeps a failed dev session alive: serves the error on the dev port and relaunches on the next project change.
	 *
	 * @remarks
	 * The error page is closed, and the close awaited, before the next child spawns: the child binds through the port
	 * manager, which would otherwise find the port taken and move to another one. A launch plan that failed has no
	 * environment to read the dev address from, so it only waits; so does a session whose port is taken.
	 * @param recoveryWatch - The watch a relaunched child started with, or none for the first child.
	 * @param failure - The failed child and the address it would have served on.
	 */
	const waitForFix = async (recoveryWatch, failure) => {
		const watch = recoveryWatch ?? (await watchProjectForRestart(projectRoot(), Date.now()));
		const errorPage = failure ? serveErrorPage(failure) : undefined;
		watch.relaunchOnChange(async () => {
			await (await errorPage)?.close();
			void launchChild('a change after a failed start');
		});
	};

	await launchChild();
}

/** Serves a failed dev start, or logs why it cannot and resolves nothing. */
async function serveErrorPage(failure) {
	try {
		const errorPage = await serveDevStartError(failure);
		logger.info(`Serving the error on ${errorPage.origin} until the next change.`);
		return errorPage;
	} catch (error) {
		logger.warn(`Cannot serve the error on port ${failure.port}: ${error.message}`);
		return undefined;
	}
}

async function runServerCommand(rawArgs, definition) {
	const parsed = parseServerCommandArgs(rawArgs, definition);

	if (parsed.help) {
		return;
	}

	const entry = definition.resolveEntry?.() ?? parsed.entry;
	await runEntryCommand(
		parsed.entryFlags.map((flag) => `--${flag}`),
		{ ...parsed.options, ...definition.optionOverrides, entryFile: entry },
		entry,
		definition.launchMode ?? definition.name,
	);
}

/**
 * Commands that run an entry file, keyed by name. `launchMode` defaults to the name,
 * and `resolveEntry` replaces the app entry (`app.ts`) with another script.
 *
 * @remarks
 * The `mode` option override reaches the app as `ECOPAGES_MODE`, never as an argument of its command line, which a
 * host program owns. `types` runs no app and sets none.
 */
const SERVER_COMMANDS = {
	dev: {
		description: 'Start the development server.',
		launchMode: 'dev',
		optionOverrides: { nodeEnv: 'development', mode: 'dev' },
	},
	'dev:watch': {
		description:
			'Start the development server and restart it on every server change, instead of swapping the changed modules.',
		launchMode: 'dev',
		optionOverrides: { watch: true, nodeEnv: 'development', mode: 'dev' },
	},
	build: {
		description:
			'Build the project for production: pre-render the Pages in src/pages, optimize assets and images, and write the result to dist.',
		optionOverrides: { nodeEnv: 'production', mode: 'build' },
	},
	start: {
		description: 'Start the production server from the output of `ecopages build`.',
		rejectedOptions: {
			config: '`ecopages start` runs the serve config the build recorded (dist/server/eco.serve.mjs). Pass --config to `ecopages build` instead.',
		},
		optionOverrides: { nodeEnv: 'production', mode: 'start' },
		valueOptions: {
			'dist-dir':
				'      --dist-dir <dir>                    Build output directory to start (default: the only one)',
		},
	},
	types: {
		description:
			'Load eco.config.ts so processors write the types for virtual modules such as ecopages:content/posts, then exit. The app entry does not run. Run it before tsc.',
		resolveEntry: () => path.fromFileUrl(import.meta.resolve('@ecopages/core/config/write-types')),
		ignoredOptions: ['port', 'hostname', 'base-url', 'entry-file'],
		optionOverrides: { nodeEnv: 'production' },
	},
	preview: {
		description: 'Build the project for production, then serve dist/client locally to preview it.',
		optionOverrides: { nodeEnv: 'production', mode: 'preview' },
	},
};

export async function runCli(rawArgs = process.argv.slice(2)) {
	const [commandName, ...commandArgs] = rawArgs;

	const unsupportedNodeMessage = getUnsupportedNodeMessage();
	if (unsupportedNodeMessage) {
		logger.error(unsupportedNodeMessage);
		process.exit(1);
	}

	if (!commandName || commandName === '--help' || commandName === '-h') {
		console.log(withBrandBanner(pkg.version, getMainHelpText()));
		return;
	}

	if (commandName === '--version') {
		console.log(pkg.version);
		return;
	}

	try {
		const serverCommand = Object.hasOwn(SERVER_COMMANDS, commandName) ? SERVER_COMMANDS[commandName] : undefined;
		if (serverCommand) {
			await runServerCommand(commandArgs, { name: commandName, ...serverCommand });
			return;
		}

		switch (commandName) {
			case 'init': {
				const { runInitCommand } = await import('./init.js');
				await runInitCommand(commandArgs, logger);
				return;
			}
			default:
				throw new Error(`Unknown command \`${commandName}\`.`);
		}
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		logger.error(message);
		process.exit(1);
	}
}

if (!process.env.VITEST) {
	runCli();
}
