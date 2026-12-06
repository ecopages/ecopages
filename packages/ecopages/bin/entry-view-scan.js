import { path } from '@ecopages/file-system/path';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

/**
 * The environment variable that hands `scan-entry-views.js` the marker of its result line: a value the parent draws
 * for each run, so no line the config logs can be read as the result.
 */
export const SCAN_RESULT_MARKER_ENV = 'ECOPAGES_ENTRY_VIEWS_MARKER';

/** How long the scan of the entry's graph may take before the launch fails. */
const SCAN_TIMEOUT_MS = 120_000;

/**
 * The options of Bun's runtime that decide which file an import resolves to, with whether each takes a value: the
 * only options the scan is launched with.
 *
 * @remarks
 * Every other option is left out, a lifecycle option above all: `--watch` or `--hot` would keep the scan running, and
 * `--preload` would run the preload that launched it again.
 */
const RESOLUTION_OPTIONS = new Map([
	['--conditions', true],
	['--tsconfig-override', true],
	['--no-addons', false],
	['--preserve-symlinks', false],
]);

/**
 * The options among `execArgv` that decide which file an import resolves to ({@link RESOLUTION_OPTIONS}), in order,
 * each with its value.
 *
 * @remarks
 * Bun puts the options of `BUN_OPTIONS` in `process.execArgv` too, so these are the resolution options of the launch
 * wherever they were given.
 *
 * @param {readonly string[]} execArgv
 * @returns {string[]}
 */
export function resolutionFlags(execArgv) {
	const flags = [];
	for (let index = 0; index < execArgv.length; index++) {
		const flag = execArgv[index];
		const [name] = flag.split('=', 1);
		const takesValue = RESOLUTION_OPTIONS.get(name);
		if (takesValue === undefined) continue;
		if (!takesValue || flag.includes('=')) flags.push(flag);
		else if (execArgv[index + 1] !== undefined) flags.push(flag, execArgv[++index]);
	}
	return flags;
}

/**
 * The views of the entry's import graph, with their Integration, from `scan-entry-views.js` run in a process of its
 * own, since the scan finalizes the config the entry's `createApp` finalizes.
 *
 * @remarks
 * The scan runs in the launch context of the entry: the same runtime, working directory and environment, the
 * resolution options of this process ({@link resolutionFlags}), and the entry, which `scan-entry-views.js` takes as its
 * first argument and makes the main module, followed by the entry's own arguments. So it resolves the views the entry
 * imports, and the config reads the arguments and main module the entry's does. No other option reaches it: its
 * environment has no `BUN_OPTIONS`, whose resolution options are already among those it is launched with, so a
 * `--watch` given there does not keep the scan running. The result is the one stdout line that starts with a marker
 * drawn for this run, followed by a space.
 *
 * @param {string} entryPath
 * @param {{ command?: string, execArgv?: readonly string[], args?: readonly string[], cwd?: string }} [options] -
 * The runtime that runs the scan and what it inherits, by default this process's.
 * @returns {Map<string, string>}
 * @throws When the scan fails or does not finish within {@link SCAN_TIMEOUT_MS}, with its output.
 */
export function scanEntryViews(entryPath, options = {}) {
	const {
		command = process.execPath,
		execArgv = process.execArgv,
		args = process.argv.slice(2),
		cwd = path.cwd(),
	} = options;
	const script = path.toNative(path.fromFileUrl(import.meta.resolve('./scan-entry-views.js')));
	const marker = `ecopages-entry-views-${randomUUID()}`;
	const result = spawnSync(command, [...resolutionFlags(execArgv), script, entryPath, ...args], {
		cwd,
		encoding: 'utf8',
		env: scanEnvironment(marker),
		timeout: SCAN_TIMEOUT_MS,
	});
	const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
	if (result.error?.code === 'ETIMEDOUT') {
		throw new Error(
			`ecopages: the scan of ${entryPath} for views did not finish within ${SCAN_TIMEOUT_MS / 1000} s.\n${output}`,
		);
	}
	const lines = (result.stdout ?? '').split('\n').filter((line) => line.startsWith(`${marker} `));
	if (result.status !== 0 || lines.length !== 1) {
		throw new Error(`ecopages: the scan of ${entryPath} for views failed.\n${output}`);
	}
	return new Map(JSON.parse(lines[0].slice(marker.length + 1)));
}

/**
 * The environment of the scan: this process's, with the marker of its result line and without `BUN_OPTIONS`.
 *
 * @param {string} marker
 * @returns {NodeJS.ProcessEnv}
 */
function scanEnvironment(marker) {
	const env = { ...process.env, [SCAN_RESULT_MARKER_ENV]: marker };
	delete env.BUN_OPTIONS;
	return env;
}
