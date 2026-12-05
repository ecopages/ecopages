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
 * The flags among `execArgv` that decide which file an import resolves to: each `--conditions` and `--no-addons`.
 *
 * @remarks
 * Only these are passed on, so the scan resolves the entry's graph as the entry does, without the preload that
 * launched it or a flag such as `--watch` that would keep it running.
 *
 * @param {readonly string[]} execArgv
 * @returns {string[]}
 */
export function resolutionFlags(execArgv) {
	const flags = [];
	for (let index = 0; index < execArgv.length; index++) {
		const flag = execArgv[index];
		if (flag.startsWith('--conditions=') || flag === '--no-addons') flags.push(flag);
		else if (flag === '--conditions' && execArgv[index + 1] !== undefined) flags.push(flag, execArgv[++index]);
	}
	return flags;
}

/**
 * The views of the entry's import graph, with their Integration, from `scan-entry-views.js` run in a process of its
 * own, since the scan finalizes the config the entry's `createApp` finalizes.
 *
 * @remarks
 * The scan runs in the launch context of the entry: the same runtime, working directory and environment, the
 * resolution flags of this process ({@link resolutionFlags}), and the entry, which `scan-entry-views.js` takes as its
 * first argument and makes the main module, followed by the entry's own arguments. So it resolves the views the entry
 * imports, and the config reads the arguments and main module the entry's does. Other flags, such as `--preload`,
 * `--watch` or `--hot`, are not passed on. The result is the one stdout line that starts with a marker drawn for this
 * run, followed by a space.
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
		env: { ...process.env, [SCAN_RESULT_MARKER_ENV]: marker },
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
