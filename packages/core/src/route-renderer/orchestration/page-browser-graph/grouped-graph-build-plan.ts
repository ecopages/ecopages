import type { AssetDefinition } from '../../../assets/asset-processing-service/assets.types.ts';
import type { PageClientBuildEntry } from '../ownership-graph/page-client-plan.ts';

export type PlannedPageClientBuildEntry = PageClientBuildEntry & {
	integrationName: string;
};

/**
 * The browser scripts one Integration's production routes need from the app-wide browser build, collected before
 * rendering.
 */
export type GroupedGraphBuildPlan = {
	integrationName: string;
	/**
	 * Component scripts, Page Browser Graph dependencies and contribution scripts the build can bundle, prepared
	 * as asset processing prepares them, so each one is recorded under the key rendering looks it up with.
	 */
	bundledScripts: ReadonlyArray<AssetDefinition>;
	/** Island and lazy entries, each with the Integration that declared it. */
	pageClientEntries: ReadonlyArray<PlannedPageClientBuildEntry>;
	/**
	 * The stylesheet files the planned routes' Components deliver, declared or discovered, which the browser build
	 * checks a script's CSS Module import against.
	 */
	deliveredStylesheets: ReadonlyArray<string>;
	/**
	 * The stylesheets every planned route that bundles a script delivers, by the script's declared dependency key
	 * (`getDeclaredDependencyKey`), so the browser build checks each script against its own Pages only.
	 */
	deliveredStylesheetsByScript?: ReadonlyMap<string, ReadonlyArray<string>>;
};
