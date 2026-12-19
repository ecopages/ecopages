/**
 * Splits `NODE_OPTIONS` into flags as Node does (`ParseNodeOptionsEnvVar` in `src/node_options.cc`).
 *
 * @remarks
 * A space ends a flag outside double quotes; quotes group and are dropped, and inside them a backslash takes the next
 * character as it is. Any other whitespace, and a backslash outside quotes, is part of the flag.
 */
export function parseNodeOptions(value: string): string[] {
	const flags: string[] = [];
	let quoted = false;
	let startsFlag = true;
	for (let index = 0; index < value.length; index++) {
		let char = value[index]!;
		if (char === '\\' && quoted && index + 1 < value.length) {
			char = value[++index]!;
		} else if (char === ' ' && !quoted) {
			startsFlag = true;
			continue;
		} else if (char === '"') {
			quoted = !quoted;
			continue;
		}
		if (startsFlag) flags.push(char);
		else flags[flags.length - 1] += char;
		startsFlag = false;
	}
	return flags;
}

/**
 * The flags of the build process, in the order its runtime applies them.
 *
 * @remarks
 * Node applies `NODE_OPTIONS` before its command line (`process.execArgv`), so a command-line flag comes later and
 * wins. Bun ignores `NODE_OPTIONS`, and puts the flags of `BUN_OPTIONS` in `process.execArgv` itself.
 */
function runtimeFlags(runtime: ResolveRuntime): string[] {
	if (runtime === 'bun') return [...process.execArgv];
	return [...parseNodeOptions(process.env.NODE_OPTIONS ?? ''), ...process.execArgv];
}

/**
 * Whether the boolean flag spelled by any of `names` is on: the last of `--<name>` and `--no-<name>` wins, and with
 * neither it is on.
 *
 * @remarks
 * Node reads `_` in a flag name as `-`.
 */
function isFlagOn(flags: readonly string[], names: readonly string[]): boolean {
	let on = true;
	for (const flag of flags) {
		const flagName = flag.split('=', 1)[0]!.replaceAll('_', '-');
		if (names.some((name) => flagName === `--${name}`)) on = true;
		else if (names.some((name) => flagName === `--no-${name}`)) on = false;
	}
	return on;
}

/** The spellings of Node's `require(esm)` flag: `--require-module`, and the earlier `--experimental-require-module`. */
const REQUIRE_MODULE_FLAGS = ['require-module', 'experimental-require-module'];

/**
 * The conditions given with `--conditions` or `-C`.
 *
 * @remarks
 * Each flag names one condition, as Node 24 and Bun read it: `--conditions=a,b` is the condition `a,b`, not `a` and
 * `b`. Repeat the flag to give several.
 */
function readUserConditions(flags: readonly string[]): string[] {
	const conditions: string[] = [];
	for (let index = 0; index < flags.length; index++) {
		const flag = flags[index]!;
		const inline = /^(?:--conditions=|-C)(.+)$/u.exec(flag);
		if (inline) conditions.push(inline[1]!);
		else if ((flag === '--conditions' || flag === '-C') && flags[index + 1]) conditions.push(flags[++index]!);
	}
	return conditions;
}

/** The runtime that runs the build, and the built graph at `ecopages start`, whose default conditions it resolves with. */
export type ResolveRuntime = 'bun' | 'node';

/**
 * Whether Bun `version` enables the `module-sync` condition.
 *
 * @remarks
 * Bun enables it from 1.5.0, for an `import` and for a `require()`, and no flag turns it off.
 */
export function bunEnablesModuleSync(version: string): boolean {
	const [major, minor] = version.split('.').map(Number) as [number, number];
	return major > 1 || (major === 1 && minor >= 5);
}

/**
 * The conditions `runtime`, run with `flags`, resolves a package import with, besides the import kind's own (`import`
 * or `require`) and `default`.
 *
 * @remarks
 * Node 24 adds `node`, `node-addons` unless `--no-addons`, and `module-sync` while `require(esm)` is on
 * (`lib/internal/modules/esm/utils.js`). Bun adds `bun`, `node`, `node-addons` unless `--no-addons`, and `module-sync`
 * from 1.5.0 ({@link bunEnablesModuleSync}). Both add each `--conditions` the user gives. `flags` are in the order the
 * runtime applies them, so of `--no-addons` and `--addons` the last one counts.
 *
 * `moduleSync` says whether the runtime enables `module-sync`. It defaults to true on Bun, as from 1.5.0, and on Node
 * to what `flags` say, `--no-require-module` or its earlier spelling `--no-experimental-require-module` turning it off.
 */
export function defaultResolveConditions(
	runtime: ResolveRuntime,
	flags: readonly string[],
	moduleSync = runtime === 'bun' || isFlagOn(flags, REQUIRE_MODULE_FLAGS),
): string[] {
	const user = readUserConditions(flags);
	const addons = isFlagOn(flags, ['addons']) ? ['node-addons'] : [];
	const sync = moduleSync ? ['module-sync'] : [];
	if (runtime === 'bun') return ['bun', ...user, 'node', ...addons, ...sync];
	return [...user, 'node', ...addons, ...sync];
}

/**
 * The conditions a server build resolves with unless the request names its own (`BuildOptions.conditions`): those
 * of the runtime that runs the build ({@link defaultResolveConditions}).
 *
 * @remarks
 * `ecopages start` runs the built graph with the same runtime and flags, so a condition the app resolves with at build
 * is the one it resolves with at run time. On Node, whether `require(esm)` is on is the process's own answer
 * (`process.features.require_module`), whichever flag or spelling set it. Bun reports `require_module` as on also in
 * versions without `module-sync`, so on Bun the version decides.
 */
export function runtimeResolveConditions(): string[] {
	const { bun } = process.versions;
	if (bun) return defaultResolveConditions('bun', runtimeFlags('bun'), bunEnablesModuleSync(bun));
	return defaultResolveConditions('node', runtimeFlags('node'), process.features.require_module);
}

/**
 * The conditions the process's own `--conditions` flags add, which the runtime that runs the graph applies only when
 * given the same flags.
 */
export function userResolveConditions(): string[] {
	return readUserConditions(runtimeFlags(process.versions.bun ? 'bun' : 'node'));
}
