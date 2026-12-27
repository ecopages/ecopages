import { readJsxImportSourcePragma, type IntegrationRuntimeContext } from '@ecopages/core/integration';
import { findIntegrationForFile } from '@ecopages/core/serve';
import { fileSystem } from '@ecopages/file-system';
import { SOLID_PLUGIN_NAME } from './solid.constants.ts';

const SOLID_RUNTIMES = new Set(['@solidjs/web', 'solid-js']);

/**
 * Tells which files Solid compiles: those with its extension, except one whose `@jsxImportSource` names another JSX
 * runtime.
 *
 * @remarks
 * A linked package names its runtime this way when the app it ends up in may give its extension to any Integration, as
 * the Dev Toolbar does.
 */
export function createSolidOwnership(
	integrations: IntegrationRuntimeContext['appConfig']['integrations'],
): (file: string) => boolean {
	return (file) => {
		if (findIntegrationForFile(integrations, file)?.name !== SOLID_PLUGIN_NAME) return false;
		const runtime = fileSystem.exists(file) ? readJsxImportSourcePragma(fileSystem.readFileSync(file)) : undefined;
		return runtime === undefined || SOLID_RUNTIMES.has(runtime);
	};
}
