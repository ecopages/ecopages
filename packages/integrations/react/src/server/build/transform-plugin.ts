import { isDevelopmentRuntime, isPathInside } from '@ecopages/core/build';
import { requireAppRuntime, type IntegrationRuntimeContext } from '@ecopages/core/integration';
import type { EcoBuildFilter, EcoBuildPlugin, EcoBuildPluginBuilder } from '@ecopages/core/integration/build';
import { fileSystem } from '@ecopages/file-system';
import MagicString from 'magic-string';
import { createBrowserStub, createPageStandIn, type ClientModule } from './browser-stubs.ts';
import {
	assertDeclaresNothing,
	createClientModuleId,
	createDeclaredId,
	findDeclaredCalls,
	mayDeclareCalls,
	SERVER_FUNCTION,
	type DeclaredCall,
} from './find-calls.ts';
import { functionRoots, isCallable, isSearchedByBuild, type FunctionRoot } from './function-registry.ts';
import type { Documents } from './document-script.ts';
import { SERVER_ENVIRONMENT } from './server-environment.ts';
import { walkServerModule } from './server-walk.ts';

type AppConfig = IntegrationRuntimeContext['appConfig'];

const SCRIPT = /\.[cm]?[jt]sx?(?:\?.*)?$/;
const SOURCE_MODULES: EcoBuildFilter = { filter: SCRIPT, exclude: /^\0|\/node_modules\// };
const BROWSER_MODULES: EcoBuildFilter = { filter: SCRIPT, exclude: /^\0/ };

/** What another loader turns into script, such as MDX. */
const OTHER_MODULES: EcoBuildFilter = { filter: /^[^\0]/, exclude: SCRIPT };

const fileOf = (id: string): string => id.replace(/[?#].*$/, '');

/** The source map of a stub. Without one, the map of the module it replaces would stay, with the server code in it. */
const NO_SOURCES = { version: 3, sources: [], names: [], mappings: '' };

/**
 * The client modules what `file` declares can render, with the id each has in Flight output, and its calls. A function
 * whose code makes React elements needs Flight to send them.
 */
async function readReach<Call extends DeclaredCall>(
	app: AppConfig,
	build: Pick<EcoBuildPluginBuilder, 'addWatchFile' | 'resolve' | 'entrypoints'>,
	file: string,
	calls: readonly Call[],
	documents: Documents,
): Promise<{ clientModules: ClientModule[]; calls: Call[] }> {
	const { sourceKeys } = requireAppRuntime(app);
	const functions = calls.filter(({ kind }) => kind === SERVER_FUNCTION).map(({ exportName }) => exportName);
	const { clientModules, elementFunctions } = await walkServerModule(build, file, documents, functions);
	return {
		clientModules: clientModules.map((use) => ({ ...use, id: createClientModuleId(sourceKeys.key(use.file)) })),
		calls: calls.map((call) => ({
			...call,
			needsFlight: call.needsFlight || elementFunctions.has(call.exportName),
		})),
	};
}

/**
 * Gives each server part and function its identity in the module server components use, and puts a stand-in in place of
 * the module for Pages.
 *
 * @remarks
 * The identity is an argument after the author's own, so the module stays the one the author wrote.
 */
export function createServerIdentityPlugin(app: AppConfig, documents: Documents): EcoBuildPlugin {
	return {
		name: 'ecopages-react-server-identity',
		environments: ['server'],
		setup(build) {
			build.transform(OTHER_MODULES, (code, id) => assertDeclaresNothing(fileOf(id), code));
			build.transform(SOURCE_MODULES, async (code, id) => {
				if (!mayDeclareCalls(code)) return undefined;
				const filePath = fileOf(id);
				const file = requireAppRuntime(app).sourceKeys.key(filePath);
				const calls = findDeclaredCalls(filePath, code).map((call) => ({
					...call,
					identity: {
						id: createDeclaredId(file, call.exportName),
						name: call.exportName,
						file,
						takesChildren: call.takesChildren,
					},
				}));
				if (calls.length === 0) return undefined;
				if (!id.endsWith(SERVER_ENVIRONMENT)) {
					const reach = await readReach(app, build, filePath, calls, documents);
					return { code: createPageStandIn(filePath, reach.calls, reach.clientModules), map: NO_SOURCES };
				}
				const source = new MagicString(code, { filename: id });
				for (const { argumentEnd, identity } of calls)
					source.appendLeft(argumentEnd, `, ${JSON.stringify(identity)}`);
				return {
					code: source.toString(),
					map: source.generateMap({ source: id, includeContent: true, hires: 'boundary' }),
				};
			});
		},
	};
}

/** Refuses a declaration the build would not transform, or whose function it would not find. */
function assertDeclaredInApp(file: string, calls: readonly DeclaredCall[], roots: readonly FunctionRoot[]): void {
	const namesOf = (declared: readonly DeclaredCall[]) => declared.map(({ exportName }) => exportName).join(', ');
	if (file.includes('/node_modules/')) {
		throw new Error(
			`${file} declares ${namesOf(calls)} in an installed package. The build changes only the app and the packages linked to it, so declare them in the app and call the package from there.`,
		);
	}
	const callable = calls.filter(isCallable);
	if (callable.length === 0 || isSearchedByBuild(file, roots)) return;
	throw new Error(
		`${file} declares ${namesOf(callable)}, and the build finds functions only in ${roots.map(({ folder }) => folder).join(', ')}, outside test files, hidden folders, node_modules and a dist folder that no package exports. Move the file there, or list its package in the app's package.json.`,
	);
}

/**
 * The stub the browser gets in place of the module `file`, or `undefined` when that declares no part or function.
 *
 * @param source - The module as its author wrote it. Other plugins remove the server imports a stub is made without.
 */
export async function readBrowserStub(
	app: AppConfig,
	build: Pick<EcoBuildPluginBuilder, 'addWatchFile' | 'resolve' | 'entrypoints'>,
	file: string,
	source: string,
	documents: Documents,
): Promise<string | undefined> {
	if (!mayDeclareCalls(source)) return undefined;
	const calls = findDeclaredCalls(file, source);
	if (calls.length === 0) return undefined;
	assertDeclaredInApp(file, calls, functionRoots(app));
	const { sourceKeys } = requireAppRuntime(app);
	const reach = await readReach(app, build, file, calls, documents);
	const fastRefresh = isDevelopmentRuntime() && isPathInside(file, app.absolutePaths.srcDir);
	return createBrowserStub(sourceKeys.key(file), reach.calls, reach.clientModules, fastRefresh);
}

/**
 * Puts a stub in place of each module that declares server parts or functions in the browser build.
 *
 * @remarks
 * The stub imports nothing the module imported but its client modules, so a database module behind a part never enters
 * the browser graph. It reads the file, because another plugin may have changed `code` already: without its server
 * imports a module may no longer look like one that declares anything.
 */
export function createBrowserStubPlugin(app: AppConfig, documents: Documents): EcoBuildPlugin {
	return {
		name: 'ecopages-react-server-browser-stubs',
		environments: ['browser'],
		setup(build) {
			build.transform(OTHER_MODULES, (code, id) => assertDeclaresNothing(fileOf(id), code));
			build.transform(BROWSER_MODULES, async (code, id) => {
				const file = fileOf(id);
				if (!fileSystem.exists(file)) return assertDeclaresNothing(file, code);
				if (file.includes('/node_modules/') && !mayDeclareCalls(code)) return undefined;
				const stub = await readBrowserStub(app, build, file, fileSystem.readFileSync(file), documents);
				return stub === undefined ? undefined : { code: stub, map: NO_SOURCES };
			});
		},
	};
}
