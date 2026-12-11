import { sourceKeyDir, type SourceKeys } from '../../utils/source-key.ts';
import type { EcoComponentConfig } from '../../types/contracts.ts';
import { getComponentIdentity } from '../../eco/component-identity.ts';
import { resolveDiscoveredStylesheets, type DiscoveredStylesheet } from '../../eco/discovered-dependency-paths.ts';
import { assertNoRemovedModules } from '../../eco/page-dependency-contributions.ts';
import { declareAssetEntries, type DeclaredAsset, type InlineScriptCheck } from './declared-asset-collection.ts';
import { declareLazyScriptEntries, type DeclaredLazyScript } from './lazy-entry-collection.ts';

/** An inferred stylesheet and whether only a plain module imports it. */
export type InferredStyle = DiscoveredStylesheet & { plainModule: boolean };

/**
 * The assets one component config declares, by source key.
 *
 * @remarks
 * It covers the config alone, not its nested Components, so collection walks the graph and merges the
 * declarations of each config it reaches.
 */
export type ComponentDeclarations = {
	/** The identity file's source key. */
	file: string;
	/** Stylesheets, then eager scripts, in declaration order. */
	assets: ReadonlyArray<DeclaredAsset>;
	lazyScripts: ReadonlyArray<DeclaredLazyScript>;
	/** The source keys of the stylesheets the config declares by `src`. */
	explicitStyleKeys: ReadonlyArray<string>;
	inferredStyles: ReadonlyArray<InferredStyle>;
	/** Whether the config itself ships a browser script, eager or lazy. */
	declaresScript: boolean;
};

export type ComponentDeclarationErrors = {
	invalidStylesheetEntry: string;
	invalidScriptEntry: string;
	lazyScriptMissingSrc: string;
};

export type ComponentDeclarationStoreOptions = {
	/** Keys the declared paths, from the identity file's key. */
	keys: SourceKeys;
	/** Maps lazy script sources, declared in the folder `componentDir` (a key), to the public URLs used when no build output URL exists. */
	resolveLazyScripts: (componentDir: string, scripts: string[]) => string;
	errors: ComponentDeclarationErrors;
	checkInlineScript?: InlineScriptCheck;
};

/**
 * Names the app browser client entry of a lazy script for the Integration that owns its component.
 *
 * @remarks `entryHash` is {@link DeclaredLazyScript.entryHash}; only the owner varies between renders.
 */
export function createLazyEntryName(integrationName: string, entryHash: string): string {
	return `ecopages-${integrationName}-lazy-${entryHash}`;
}

/**
 * Resolves the declarations of each component config once per app.
 *
 * @remarks
 * A config is a value of the module that declares it, so its declarations are fixed for the life of that module
 * instance: the file paths, the lazy entry keys never change while the config
 * exists. A development edit re-imports the module, and the new config is resolved afresh. Configs are held
 * weakly, so a dropped module instance takes its declarations with it.
 */
export class ComponentDeclarationStore {
	private readonly declarationsByConfig = new WeakMap<EcoComponentConfig, ComponentDeclarations | null>();
	private readonly options: ComponentDeclarationStoreOptions;

	constructor(options: ComponentDeclarationStoreOptions) {
		this.options = options;
	}

	/** Returns the declarations of `config`, or `undefined` when it has no identity file and so takes no part. */
	get(config: EcoComponentConfig): ComponentDeclarations | undefined {
		let declarations = this.declarationsByConfig.get(config);
		if (declarations === undefined) {
			declarations = this.resolve(config);
			this.declarationsByConfig.set(config, declarations);
		}
		return declarations ?? undefined;
	}

	private resolve(config: EcoComponentConfig): ComponentDeclarations | null {
		const identityFile = getComponentIdentity(config)?.file;
		if (!identityFile) return null;

		const { keys, errors } = this.options;
		const file = keys.toKey(identityFile);
		assertNoRemovedModules(identityFile, config.dependencies);
		const dir = sourceKeyDir(file);
		const stylesheetEntries = config.dependencies?.stylesheets ?? [];
		const scriptEntries = config.dependencies?.scripts ?? [];
		const discovered = resolveDiscoveredStylesheets(config);
		const assets = declareAssetEntries({
			stylesheetEntries,
			scriptEntries,
			componentDir: dir,
			componentFile: file,
			keys,
			errors,
			checkInlineScript: this.options.checkInlineScript,
		});
		const lazyScripts = declareLazyScriptEntries({
			scriptEntries,
			keys,
			componentDir: dir,
			componentFile: file,
			resolveLazyScripts: this.options.resolveLazyScripts,
			lazyScriptMissingSrcMessage: errors.lazyScriptMissingSrc,
		});
		return {
			file,
			assets,
			lazyScripts,
			explicitStyleKeys: stylesheetEntries
				.map((style) => (typeof style === 'string' ? style : style.src))
				.filter((src): src is string => Boolean(src))
				.map((src) => keys.declared(dir, src)),
			inferredStyles: [
				...discovered.imported.map((style) => ({ ...style, plainModule: false })),
				...discovered.plainModules.map((style) => ({ ...style, plainModule: true })),
			],
			declaresScript: lazyScripts.length > 0 || assets.some((asset) => asset.kind === 'script'),
		};
	}
}
