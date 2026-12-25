import { path } from '@ecopages/file-system/path';
import type { EcoBuildOnLoadResult } from '@ecopages/core/integration/build';
import { recordModuleTransformProfile } from '@ecopages/core/build';
import { removeServerOnlyCode, type RequestedExports } from '@ecopages/core/integration/browser-graph';
import { REACT_CLIENT_ROOT_CALLEES } from '../plugin/react.constants.ts';
import type { ClientGraphModuleKind } from './module-classification.ts';
import type { PlannedModule } from './requested-exports-plan.ts';

export type TransformClientGraphModuleOptions = {
	filePath: string;
	/** The module after read-file inlining, with its parse when the caller has one. */
	module: PlannedModule;
	category: ClientGraphModuleKind;
	requestedExports: RequestedExports | undefined;
};

/**
 * Applies import transforms to one client-graph module whose read-file calls are already inlined.
 *
 * @remarks
 * The map leads back to the module's file, so a module whose read-file calls were inlined first has none: its map
 * would lead to the source with the placeholders.
 */
export function transformClientGraphModule(
	options: TransformClientGraphModuleOptions,
): EcoBuildOnLoadResult | undefined {
	const { module, filePath, requestedExports } = options;
	const analysisStartedAt = performance.now();
	const browserCode = removeServerOnlyCode(module.source, filePath, {
		requestedExports,
		program: module.program,
		clientRootCallees: REACT_CLIENT_ROOT_CALLEES,
	});
	recordModuleTransformProfile({
		category: options.category,
		phase: 'analysis',
		ms: performance.now() - analysisStartedAt,
	});

	if (!browserCode && !module.inlined) return undefined;
	return {
		contents: browserCode?.code ?? module.source,
		loader: path.extname(filePath).slice(1) as 'ts' | 'tsx' | 'js' | 'jsx',
		map: module.inlined ? undefined : browserCode?.map,
	};
}
