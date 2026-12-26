/**
 * Which functions the browser can call: those the script files of the browser build name, and no other.
 *
 * @remarks
 * A function is an endpoint, and one that no page asked for, such as an admin function of a shared package, must not
 * be reachable because its file is there. The route of a production start answers `404` to any other id. Development has
 * no finished set of scripts to read, so it answers for every declared function.
 *
 * A script the app declares with `inline: true` is no file of that build: it is bundled later, with the page it goes into.
 * A function only such a script calls is not in the list, so a production start answers `404` for it.
 *
 * @module
 */

import type { IntegrationRuntimeContext } from '@ecopages/core/integration';
import { fileSystem } from '@ecopages/file-system';
import { Logger } from '@ecopages/logger';
import {
	callableFunctionsPath,
	type CallableFunction,
	type CallableFunctionsFile,
} from '../runtime/callable-functions-file.ts';
import { MISSING_IDENTITY } from '../runtime/missing-identity.ts';
import { getEvaluatedGates } from '../runtime/server-function.ts';
import { findServerFunctions, type RegisteredFunction } from './function-registry.ts';

type AppConfig = IntegrationRuntimeContext['appConfig'];

const buildLogger = new Logger('[@ecopages/react]');
const GUARD_LENGTH = 100;

const readScripts = (outputs: readonly string[]): { file: string; code: string }[] =>
	outputs.filter((file) => /\.m?js$/.test(file)).map((file) => ({ file, code: fileSystem.readFileSync(file) }));

/**
 * Fails a production build whose browser scripts hold a server part or function as its author wrote it.
 *
 * @remarks
 * Each such module should have become a stub. This reads what was written, so it holds whichever build made a script and
 * whatever other plugins did. The declaring functions are in a script only when a module still calls them.
 */
export function assertNoServerCode(outputs: readonly string[]): void {
	const script = readScripts(outputs).find(({ code }) => code.includes(MISSING_IDENTITY));
	if (!script) return;
	throw new Error(
		`The browser script ${script.file} holds the code of a server component or server function. Do not deploy this build. Check that no other build plugin loads the files that call serverComponent() or serverFunction().`,
	);
}

/**
 * Lists the functions the scripts of a production build can call, writes the list a start reads, and prints it.
 *
 * @remarks
 * It looks for each id in the written scripts, so a function that tree shaking dropped is not callable. Only the value of
 * a middleware tells whether it is a guard, and the build evaluates no module to find out: the modules the Pages import
 * have run by now, and a function without a guard has failed there. A start checks the others before it listens.
 *
 * @returns The callable ones, which alone need a server.
 */
export function writeCallableFunctions(app: AppConfig, outputs: readonly string[]): RegisteredFunction[] {
	const declared = findServerFunctions(app);
	if (declared.length === 0) return [];
	const scripts = readScripts(outputs);
	const isCalled = ({ id }: RegisteredFunction) => scripts.some(({ code }) => code.includes(id));
	const callable = declared.filter(isCalled);
	const functions = callable.map(({ id, exportName, sourceKey, kind, middleware, checksInput }): CallableFunction => {
		const evaluated = getEvaluatedGates(id);
		const callers = evaluated?.callers;
		return {
			id,
			name: exportName,
			kind,
			file: sourceKey,
			callers: callers === 'anyone' ? callers : (callers?.map((position) => middleware[position]) ?? middleware),
			checksInput: evaluated?.checksInput ?? checksInput,
			checked: evaluated !== undefined,
		};
	});
	fileSystem.write(
		callableFunctionsPath(app),
		`${JSON.stringify({ version: 1, functions } satisfies CallableFunctionsFile, null, '\t')}\n`,
	);
	buildLogger.info(
		describeCallableFunctions(
			functions,
			declared.filter((entry) => !callable.includes(entry)),
		),
	);
	return callable;
}

/** The text a build prints, for a person who reviews what the app exposes. */
export function describeCallableFunctions(
	functions: readonly CallableFunction[],
	uncalled: readonly RegisteredFunction[],
): string {
	const short = (guard: string) => (guard.length > GUARD_LENGTH ? `${guard.slice(0, GUARD_LENGTH)}...` : guard);
	const describeCallers = ({ kind, callers, checksInput, checked }: CallableFunction) => {
		if (callers === 'anyone') return 'anyone';
		if (!checked) return `${callers.map(short).join(', ')}, checked when the server starts`;
		return `${callers.map(short).join(' and ')}${kind === 'refresh' && !checksInput ? ', with any props' : ''}`;
	};
	const lines = functions.map(
		(entry) =>
			`  ${entry.kind === 'refresh' ? `refresh of ${entry.name}` : entry.name} (${entry.file}): ${describeCallers(entry)}`,
	);
	const heading =
		functions.length > 0 ? 'The browser can call these functions:' : 'The browser can call no server function.';
	const rest =
		uncalled.length > 0
			? [
					`Not callable, since no script of the app calls them: ${uncalled.map(({ exportName, sourceKey }) => `${exportName} (${sourceKey})`).join(', ')}`,
				]
			: [];
	return [heading, ...lines, ...rest].join('\n');
}
