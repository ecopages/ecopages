import { createDeclaredId, SERVER_COMPONENT, SERVER_PACKAGE, type DeclaredCall } from './find-calls.ts';
import type { DeclaredIdentity } from '../types.ts';
import { SERVER_ENVIRONMENT } from './server-environment.ts';
import type { ClientModuleUse } from './server-walk.ts';

export type ClientModule = ClientModuleUse & { id: string };

/**
 * The module the browser gets in place of one that declares server parts or functions: one reference per export.
 *
 * @remarks
 * A stub that reads Flight output imports the client modules the server module reaches. They join the page's own graph,
 * so their CSS, Fast Refresh and preload work as for any import, and no manifest is needed.
 *
 * With `fastRefresh` a stub that exports only parts takes its own hot updates. The part then shows the server's new
 * output in place, and an edit does not remount the Page around it, which would lose the state of its controls.
 */
export function createBrowserStub(
	sourceKey: string,
	calls: readonly DeclaredCall[],
	clientModules: readonly ClientModule[] = [],
	fastRefresh = false,
): string {
	const helpers = new Set<string>();
	const flightHelpers = new Set<string>();
	const exports = calls.map(({ kind, exportName, needsFlight, refreshes }) => {
		const flight = needsFlight || clientModules.length > 0;
		const identity = `${JSON.stringify(createDeclaredId(sourceKey, exportName))}, ${JSON.stringify(exportName)}`;
		let call: string;
		if (kind === SERVER_COMPONENT && flight) {
			flightHelpers.add('flightPartReference');
			call = `flightPartReference(${identity}, ${refreshes})`;
		} else if (kind === SERVER_COMPONENT) {
			helpers.add('serverPartReference');
			call = `serverPartReference(${identity})`;
		} else {
			helpers.add('serverFunctionReference');
			if (flight) flightHelpers.add('readFlightResponse');
			call = `serverFunctionReference(${identity}${flight ? ', readFlightResponse' : ''})`;
		}
		return `export const ${exportName} = /* @__PURE__ */ ${call};`;
	});
	for (const name of registrarsOf(clientModules)) flightHelpers.add(name);
	return `${[
		...importFrom(helpers, 'browser'),
		...importFrom(flightHelpers, 'flight-browser'),
		...registerClientModules(clientModules.map((module) => ({ ...module, file: module.browserFile }))),
		...exports,
		...(fastRefresh && calls.every(({ kind }) => kind === SERVER_COMPONENT)
			? [
					`import { acceptModule, register } from '@ecopages/react/refresh';`,
					...calls.map(({ exportName }) => `register(${exportName}, import.meta.url, '${exportName}');`),
					'acceptModule(import.meta.url);',
				]
			: []),
	].join('\n')}\n`;
}

const importFrom = (names: ReadonlySet<string>, module: string): string[] =>
	names.size > 0 ? [`import { ${[...names].join(', ')} } from '${SERVER_PACKAGE}/runtime/${module}';`] : [];

/** Imports each client module as the page does, and registers it under the id its references have in Flight output. */
function registerClientModules(clientModules: readonly Omit<ClientModule, 'browserFile'>[]): string[] {
	return clientModules.flatMap(({ id, file, names }, index) => {
		const from = JSON.stringify(file);
		const namespace = `client${index}`;
		if (!names) {
			return [
				`import * as ${namespace} from ${from};`,
				`registerClientModule(${JSON.stringify(id)}, ${namespace});`,
			];
		}
		const islands = names.map((name, position) => ({ name, local: `${namespace}_${position}` }));
		return [
			`import { ${islands.map(({ name, local }) => `${name} as ${local}`).join(', ')} } from ${from};`,
			`registerIslands(${JSON.stringify(id)}, { ${islands.map(({ name, local }) => `get ${name}() { return ${local}; }`).join(', ')} });`,
		];
	});
}

/** The functions {@link registerClientModules} calls for `clientModules`. */
const registrarsOf = (clientModules: readonly ClientModule[]): string[] => [
	...new Set(clientModules.map(({ names }) => (names ? 'registerIslands' : 'registerClientModule'))),
];

/**
 * The module Pages get on the server in place of one that declares server parts or functions.
 *
 * @remarks
 * The module itself runs once, as its copy for server components (`server-environment.ts`). This one renders what the
 * copy exports and makes HTML of it with the React of the Page, so it imports the client modules as the browser stub does.
 */
export function createPageStandIn(
	file: string,
	calls: readonly (DeclaredCall & { identity: DeclaredIdentity })[],
	clientModules: readonly ClientModule[],
): string {
	const sendsFlight = ({ needsFlight }: DeclaredCall) => needsFlight || clientModules.length > 0;
	const exports = calls.map((call) => {
		const { kind, exportName, identity } = call;
		const part = `flight.createPart(${JSON.stringify(identity)}, server.${exportName}, ${sendsFlight(call)})`;
		const callable = sendsFlight(call) ? `flight.answer(server.${exportName})` : `server.${exportName}`;
		return `export const ${exportName} = ${kind === SERVER_COMPONENT ? part : callable};`;
	});
	const usesFlight = calls.some((call) => call.kind === SERVER_COMPONENT || sendsFlight(call));
	return `${[
		`import * as server from ${JSON.stringify(`${file}${SERVER_ENVIRONMENT}`)};`,
		...(usesFlight
			? [
					`import * as renderer from '${SERVER_PACKAGE}/runtime/flight-renderer${SERVER_ENVIRONMENT}';`,
					...importFrom(new Set(['createFlightRuntime', ...registrarsOf(clientModules)]), 'flight-server'),
					...registerClientModules(clientModules),
					'const flight = createFlightRuntime(renderer);',
				]
			: []),
		...exports,
	].join('\n')}\n`;
}
