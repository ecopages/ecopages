import { RESOLVED_ASSETS_DIR, RESOLVED_ASSETS_VENDORS_DIR } from '../../constants.ts';
import { deepMerge } from '../../utils/deep-merge.ts';
import type {
	ContentScriptAsset,
	ContentStylesheetAsset,
	FileScriptAsset,
	FileStylesheetAsset,
	InlineContentScriptAsset,
	InlineContentStylesheetAsset,
	InlineFileScriptAsset,
	JsonScriptAsset,
	NodeModuleScriptAsset,
} from './assets.types.ts';

type CreateAssetOptions<T> = Omit<T, 'kind' | 'source' | 'inline'>;

export class AssetFactory {
	static readonly RESOLVED_ASSETS_DIR = RESOLVED_ASSETS_DIR;
	static readonly RESOLVED_ASSETS_VENDORS_DIR = RESOLVED_ASSETS_VENDORS_DIR;

	static createContentScript(options: CreateAssetOptions<ContentScriptAsset>): ContentScriptAsset {
		return {
			kind: 'script',
			source: 'content',
			position: options.position || 'body',
			...options,
		};
	}

	static createInlineContentScript(options: CreateAssetOptions<InlineContentScriptAsset>): InlineContentScriptAsset {
		return {
			...AssetFactory.createContentScript(options),
			inline: true,
		};
	}

	/**
	 * Creates an authored classic script that is written inline as it is, outside asset processing.
	 *
	 * @remarks
	 * The script is a function of its declaration, so it is never bundled, rewritten, cached or recorded.
	 * `content` is escaped for the document when the asset is processed, not here.
	 */
	static createVerbatimScript(
		options: Pick<ContentScriptAsset, 'content' | 'attributes'> & { position?: ContentScriptAsset['position'] },
	): InlineContentScriptAsset {
		return AssetFactory.createInlineContentScript({
			...options,
			position: options.position ?? 'head',
			bundle: false,
			verbatim: true,
		});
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
			attributes: deepMerge(options.attributes, { type: 'application/json' }),
			position: options.position || 'body',
			...options,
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
