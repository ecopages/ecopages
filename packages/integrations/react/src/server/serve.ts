/**
 * The serve half with server components: the React Integration's own, with the route that answers calls to server functions.
 *
 * @module
 */

import {
	isProductionRuntime,
	requireAppRuntime,
	type IntegrationRuntimeContext,
	type ServeIntegration,
} from '@ecopages/core/integration';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import {
	createServeIntegration as createReactServeIntegration,
	type ReactBuildHooks,
	type ReactServeOptions,
} from '../serve.ts';
import type { ReactNode } from 'react';
import { createServerFunctionRoute } from './runtime/endpoint.ts';
import { callableFunctionsPath, type CallableFunctionsFile } from './runtime/callable-functions-file.ts';
import type { ServerFunctionsOptions } from './runtime/function-limits.ts';
import { FUNCTION_REGISTRY_FILE } from './runtime/function-registry-file.ts';
import { inspectServerParts } from './runtime/inspect-part.ts';
import { refuseForeignComponent } from './runtime/foreign-component.ts';
import { wrapInsideFlight } from './runtime/lazy-trigger.ts';
import { getServerFunctionDefinition, type ServerFunctionDefinition } from './runtime/server-function.ts';

export type ReactServerServeOptions = { react: ReactServeOptions; functions?: ServerFunctionsOptions };

export type ReactServerBuildHooks = ReactBuildHooks & {
	/** Finds the function an id names in the sources as they are now. */
	findFunction: (app: IntegrationRuntimeContext['appConfig'], id: string) => FunctionLocation | undefined;
};

/** Where a function is declared. */
export type FunctionLocation = { file: string; exportName: string };

type FunctionRegistry = { serverFunctions: ReadonlyMap<string, () => Promise<unknown>> };

function readCallableFunctions(appConfig: IntegrationRuntimeContext['appConfig']): CallableFunctionsFile['functions'] {
	const file = callableFunctionsPath(appConfig);
	if (!fileSystem.exists(file)) return [];
	return (JSON.parse(fileSystem.readFileSync(file)) as CallableFunctionsFile).functions;
}

const isCallable = (appConfig: IntegrationRuntimeContext['appConfig'], wanted: string): boolean =>
	readCallableFunctions(appConfig).some(({ id }) => id === wanted);

type FindFunction = (id: string) => Promise<ServerFunctionDefinition | undefined>;

/** Finds the functions a production build lists, in the registry module it emitted. */
function createProductionFinder({ appConfig }: IntegrationRuntimeContext, callable: ReadonlySet<string>): FindFunction {
	const file = path.join(appConfig.absolutePaths.workDir, FUNCTION_REGISTRY_FILE);
	return async (id) => {
		if (!callable.has(id)) return undefined;
		const { serverFunctions } =
			await requireAppRuntime(appConfig).moduleLoader.importModule<FunctionRegistry>(file);
		return getServerFunctionDefinition(await serverFunctions.get(id)?.());
	};
}

/**
 * Finds a function in the sources of the app and its linked packages.
 *
 * @remarks
 * It reads no file a build or an earlier start left, and a place it remembers only saves the search: an id is the hash
 * of a file and a name, so it never means another function. What was requested or edited before cannot change an answer.
 *
 * It answers for every declared function, since development has no finished browser scripts. A production process that
 * runs from the sources, such as a build, still answers only for those its scripts name.
 */
function createDevelopmentFinder(
	{ appConfig }: IntegrationRuntimeContext,
	findFunction: ReactServerBuildHooks['findFunction'],
): FindFunction {
	const known = new Map<string, FunctionLocation>();
	const load = async ({ file, exportName }: FunctionLocation) => {
		const module = await requireAppRuntime(appConfig).moduleLoader.importModule<Record<string, unknown>>(file);
		return getServerFunctionDefinition(module[exportName]);
	};
	return async (id) => {
		if (isProductionRuntime() && !isCallable(appConfig, id)) return undefined;
		const last = known.get(id);
		const definition = last && fileSystem.exists(last.file) ? await load(last) : undefined;
		if (definition) return definition;
		const location = findFunction(appConfig, id);
		if (!location) return undefined;
		known.set(id, location);
		return await load(location);
	};
}

/**
 * Loads each function whose module the build did not run, so one without a guard stops the start.
 *
 * @remarks
 * The declaration itself throws. Such a function is one that no Page imports statically, only a lazy component does.
 */
async function checkUnseenFunctions(context: IntegrationRuntimeContext): Promise<void> {
	const unseen = readCallableFunctions(context.appConfig).filter(({ checked }) => !checked);
	const find = createProductionFinder(context, new Set(unseen.map(({ id }) => id)));
	for (const { id, name, file } of unseen) {
		if (!(await find(id))) throw new Error(`${name} (${file}) is no server function when its module runs.`);
	}
}

/** The React Integration's serve half with the function route, which a production start leaves out when it has none. */
export function createServeIntegration(
	options: ReactServerServeOptions,
	build?: ReactServerBuildHooks,
): ServeIntegration<ReactNode> {
	inspectServerParts(build ? 'refuse' : 'log');
	const react = createReactServeIntegration(options.react, build, {
		wrapFlightContent: wrapInsideFlight,
		refuseForeignComponent,
	});
	return {
		...react,
		async setup(context) {
			await react.setup?.(context);
			if (!build) await checkUnseenFunctions(context);
		},
		routes(context) {
			const { appConfig } = context;
			const callable = new Set(build ? [] : readCallableFunctions(appConfig).map(({ id }) => id));
			if (!build && callable.size === 0) return [];
			return [
				createServerFunctionRoute({
					...options.functions,
					appMaxBodySize: appConfig.maxRequestBodySize,
					find: build
						? createDevelopmentFinder(context, build.findFunction)
						: createProductionFinder(context, callable),
				}),
			];
		},
	};
}
