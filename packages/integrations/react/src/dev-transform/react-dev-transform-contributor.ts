import type { EcoBuildPlugin } from '@ecopages/core/integration/build';
import type {
	DevTransformBundleContributor,
	DevTransformFileAccess,
	DevTransformVendorEntries,
} from '@ecopages/core/integration/build';
import type { ReactHmrStrategy } from '../hmr/hmr-strategy.ts';

export type ReactDevTransformContributorOptions = {
	strategy: ReactHmrStrategy;
	/** Browser plugins that must also change the linked packages a vendor build bundles. */
	vendorPlugins?: () => readonly EcoBuildPlugin[];
};

/**
 * Supplies React module plugins for the core dev transform bundler.
 */
export class ReactDevTransformContributor implements DevTransformBundleContributor {
	private readonly strategy: ReactHmrStrategy;
	private readonly vendorPlugins: () => readonly EcoBuildPlugin[];

	constructor(options: ReactDevTransformContributorOptions) {
		this.strategy = options.strategy;
		this.vendorPlugins = options.vendorPlugins ?? (() => []);
	}

	ownsModule(sourcePath: string, variant?: string): boolean {
		return this.strategy.ownsDevTransformEntrypoint(sourcePath, variant);
	}

	async getModulePlugins(
		sourcePath: string,
		variant: string | undefined,
		access: DevTransformFileAccess,
	): Promise<readonly EcoBuildPlugin[]> {
		return this.strategy.createDevTransformPlugins(sourcePath, variant, access);
	}

	getVendorEntries(): DevTransformVendorEntries {
		return this.strategy.getVendorEntries();
	}

	async getVendorBundlePlugins(access: DevTransformFileAccess): Promise<readonly EcoBuildPlugin[]> {
		return [...(await this.strategy.getVendorBundlePlugins(access)), ...this.vendorPlugins()];
	}
}
