/**
 * Which functions the browser can call: those its own scripts name, and no other.
 *
 * @remarks
 * A function is an endpoint, and one that no page asked for, such as an admin function of a shared package, must not
 * be reachable because its file is there. The route of a production start answers `404` to any other id. Development has
 * no finished set of scripts to read, so it answers for every declared function.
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
import { getEvaluatedCallers } from '../runtime/server-function.ts';
import { findServerFunctions, type RegisteredFunction } from './function-registry.ts';

type AppConfig = IntegrationRuntimeContext['appConfig'];

const buildLogger = new Logger('[@ecopages/react-server]');
const GUARD_LENGTH = 100;

/**
 * Lists the functions the scripts of a production build can call, writes the list a start reads, and prints it.
 *
 * @remarks
 * It looks for each id in the written scripts, so a function that tree shaking dropped is not callable. Only the value of
 * a middleware tells whether it is a guard, and the build evaluates no module to find out: the modules the Pages import
 * have run by now, and a function without a guard has failed there. A start checks the others before it listens.
 */
export function writeCallableFunctions(app: AppConfig, outputs: readonly string[]): void {
	const declared = findServerFunctions(app);
	if (declared.length === 0) return;
	const scripts = outputs.filter((file) => /\.m?js$/.test(file)).map((file) => fileSystem.readFileSync(file));
	const isCalled = ({ id }: RegisteredFunction) => scripts.some((script) => script.includes(id));
	const functions = declared
		.filter(isCalled)
		.map(({ id, exportName, sourceKey, kind, middleware, checksInput }): CallableFunction => {
			const callers = getEvaluatedCallers(id);
			return {
				id,
				name: exportName,
				kind,
				file: sourceKey,
				callers:
					callers === 'anyone' ? callers : (callers?.map((position) => middleware[position]) ?? middleware),
				checksInput,
				checked: callers !== undefined,
			};
		});
	fileSystem.write(
		callableFunctionsPath(app),
		`${JSON.stringify({ version: 1, functions } satisfies CallableFunctionsFile, null, '\t')}\n`,
	);
	buildLogger.info(
		describeCallableFunctions(
			functions,
			declared.filter((entry) => !isCalled(entry)),
		),
	);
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
