import type { EcoPagesAppConfig } from '../../../config/internal-types.ts';
import type { ResolvedLazyTrigger } from '../../../types/contracts.ts';
import {
	AssetFactory,
	type AssetResolver,
	type ProcessedAsset,
} from '../../../assets/asset-processing-service/index.ts';
import { buildGlobalInjectorMapScript } from '../../../eco/global-injector-map.ts';
import { GLOBAL_INJECTOR_MAP_TYPE } from '../../../types/partial.ts';

/** The package script that boots the global lazy injector, the same file on every page. */
export const GLOBAL_INJECTOR_BOOTSTRAP_PACKAGE = '@ecopages/core/global-injector-bootstrap';

/**
 * Builds processed global-injector map and bootstrap assets for resolved lazy triggers.
 */
export async function buildGlobalInjectorAssets(
	appConfig: EcoPagesAppConfig,
	assetResolver: AssetResolver,
	triggers: ResolvedLazyTrigger[],
	currentIntegrationName: string,
): Promise<ProcessedAsset[]> {
	const mapScript = AssetFactory.createInlineScript({
		name: 'ecopages-global-injector-map',
		content: buildGlobalInjectorMapScript(triggers),
		attributes: { type: GLOBAL_INJECTOR_MAP_TYPE },
		packageRole: 'keep-separate',
	});
	const bootstrapScript = AssetFactory.createNodeModuleScript({
		position: 'head',
		name: 'ecopages-global-injector-bootstrap',
		importPath: GLOBAL_INJECTOR_BOOTSTRAP_PACKAGE,
		attributes: { type: 'module' },
		packageRole: 'keep-separate',
		bundle: true,
	});

	const integration = appConfig.integrations?.find((entry) => entry.name === currentIntegrationName);
	return assetResolver.processDependencies([mapScript, bootstrapScript], integration);
}
