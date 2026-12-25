import { createDeclaredId, SERVER_COMPONENT, SERVER_PACKAGE, type DeclaredCall } from './find-calls.ts';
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
	if (clientModules.length > 0) flightHelpers.add('registerClientModule');
	const importFrom = (names: ReadonlySet<string>, module: string) =>
		names.size > 0 ? [`import { ${[...names].join(', ')} } from '${SERVER_PACKAGE}/runtime/${module}';`] : [];
	return `${[
		...importFrom(helpers, 'browser'),
		...importFrom(flightHelpers, 'flight-browser'),
		...clientModules.flatMap(({ id, file, names }, index) => {
			const locals = names?.map((name, position) => ({ name, local: `client${index}_${position}` }));
			const imported = locals
				? `{ ${locals.map(({ name, local }) => `${name} as ${local}`).join(', ')} }`
				: `* as client${index}`;
			const module = locals
				? `{ ${locals.map(({ name, local }) => `${name}: ${local}`).join(', ')} }`
				: `client${index}`;
			return [
				`import ${imported} from ${JSON.stringify(file)};`,
				`registerClientModule(${JSON.stringify(id)}, ${module});`,
			];
		}),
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
