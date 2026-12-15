import { RESOLVED_ASSETS_DIR, RESOLVED_ASSETS_VENDORS_DIR } from '../../constants.ts';
import { deepMerge } from '../../utils/deep-merge.ts';
import type {
	DistributiveOmit,
	ContentScriptAsset,
	ContentStylesheetAsset,
	FileScriptAsset,
	FileStylesheetAsset,
	InlineContentStylesheetAsset,
	InlineFileScriptAsset,
	JsonScriptAsset,
	NodeModuleScriptAsset,
} from './assets.types.ts';

type CreateAssetOptions<T> = DistributiveOmit<T, 'kind' | 'source' | 'inline'>;

export class AssetFactory {
	static readonly RESOLVED_ASSETS_DIR = RESOLVED_ASSETS_DIR;
	static readonly RESOLVED_ASSETS_VENDORS_DIR = RESOLVED_ASSETS_VENDORS_DIR;

	/**
	 * Creates a script that is written into the document as authored, outside asset processing.
	 *
	 * @remarks
	 * It is a classic script, or a data script when `attributes.type` says so. It is a function of its
	 * declaration, so it is never bundled, rewritten, cached or recorded. `content` is escaped for the document
	 * when the asset is processed, not here.
	 */
	static createInlineScript(
		options: Pick<
			ContentScriptAsset,
			'content' | 'attributes' | 'name' | 'packageRole' | 'requiredElementAttribute'
		> & {
			position?: ContentScriptAsset['position'];
		},
	): ContentScriptAsset {
		return {
			kind: 'script',
			source: 'content',
			inline: true,
			bundle: false,
			...options,
			position: options.position ?? 'head',
		};
	}

	static createFileScript(options: CreateAssetOptions<FileScriptAsset>): FileScriptAsset {
		return {
			kind: 'script',
			source: 'file',
			position: options.position || 'body',
			...options,
		};
	}

	static createInlineFileScript(options: CreateAssetOptions<InlineFileScriptAsset>): InlineFileScriptAsset {
		return {
			...AssetFactory.createFileScript(options),
			inline: true,
		};
	}

	static createNodeModuleScript(options: CreateAssetOptions<NodeModuleScriptAsset>): NodeModuleScriptAsset {
		return {
			kind: 'script',
			source: 'node-module',
			position: options.position || 'body',
			...options,
		};
	}

	static createInlineNodeModuleScript(options: CreateAssetOptions<NodeModuleScriptAsset>): NodeModuleScriptAsset {
		return {
			...AssetFactory.createNodeModuleScript(options),
			inline: true,
		};
	}

	static createJsonScript(options: CreateAssetOptions<JsonScriptAsset>): JsonScriptAsset {
		return {
			kind: 'script',
			source: 'content',
			inline: true,
			bundle: false,
			position: options.position || 'body',
			...options,
			attributes: deepMerge(options.attributes, { type: 'application/json' }),
		};
	}

	static createContentStylesheet(options: CreateAssetOptions<ContentStylesheetAsset>): ContentStylesheetAsset {
		return {
			kind: 'stylesheet',
			source: 'content',
			position: 'head',
			...options,
		};
	}

	static createInlineContentStylesheet(
		options: CreateAssetOptions<InlineContentStylesheetAsset>,
	): InlineContentStylesheetAsset {
		return {
			...AssetFactory.createContentStylesheet(options),
			inline: true,
		};
	}

	static createFileStylesheet(options: CreateAssetOptions<FileStylesheetAsset>): FileStylesheetAsset {
		return {
			kind: 'stylesheet',
			source: 'file',
			position: options.position || 'head',
			...options,
		};
	}
}
