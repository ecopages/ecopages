import { path } from '@ecopages/file-system/path';
import { ProductionBundle } from '../../../deployment/production-bundle.ts';
import { isProductionRuntime } from '../../../utils/runtime.ts';
import { requireAppRuntime } from '../../../utils/app-runtime.ts';
import type { EcoPagesAppConfig } from '../../../config/internal-types.ts';
import { restoreProductionAssetLedger } from '../../../build/production-asset-ledger.ts';
import { restorePrebuiltHtmlPageModuleScriptUrls } from '../../../html-pages/html-page-module-script-state.ts';
import { readProductionRouteList, recordedRouteSourceKeys } from '../../../build/production-route-list.ts';
import { loadProductionServerModules } from '../../../build/server/server-modules-manifest.ts';

/**
 * The source keys the build recorded on its route and template records, by path relative to the root, so a sealed
 * start keys those modules without reading the source folder, which may be gone or lie beside the root.
 */
function recordedModuleKeys(appConfig: EcoPagesAppConfig): Record<string, string> {
	const list = readProductionRouteList(appConfig);
	const templates = Object.values(loadProductionServerModules(appConfig)?.templates ?? {});
	return {
		...(list ? recordedRouteSourceKeys(list) : {}),
		...Object.fromEntries(templates.map((template) => [template.filePath, template.sourceKey])),
	};
}

/**
 * Restores the app-wide browser build `ecopages build` recorded in the asset ledger.
 *
 * @remarks
 * Rendering then resolves every script that build bundled through the ledger. With `seal`, as `ecopages start` from
 * a complete `dist/` restores it, a missing ledger is an error. Every dependency then resolves through the ledger,
 * one it does not record is an error, declared paths and project paths are keyed from the build's record
 * (`SourceKeys.seal`), and start compiles and writes nothing. The Lit static-render worker restores without sealing:
 * it renders during the build, which still processes what the ledger does not yet record. It resolves no Integration global
 * scripts: the caller resolves them after it, whether or not a ledger was restored.
 */
export async function restoreProductionBrowserBuild(
	appConfig: EcoPagesAppConfig,
	options: { seal: boolean },
): Promise<boolean> {
	const restored = isProductionRuntime() ? restoreProductionAssetLedger(appConfig) : undefined;
	if (!restored) {
		if (options.seal && isProductionRuntime()) {
			throw new Error('The production asset ledger is missing. Run `ecopages build` again.');
		}
		return false;
	}
	restorePrebuiltHtmlPageModuleScriptUrls(appConfig, restored.htmlPageModuleScriptUrls);
	if (options.seal) {
		const runtime = requireAppRuntime(appConfig);
		runtime.processedAssets.seal();
		runtime.sourceKeys.seal({
			declared: restored.declaredKeys,
			paths: restored.pathKeys,
			linkedPackages: restored.linkedPackages,
			files: recordedModuleKeys(appConfig),
			compiled: new ProductionBundle(path.resolve(appConfig.rootDir, appConfig.distDir)).readManifest()
				?.standalone?.keys,
		});
	}
	return true;
}
