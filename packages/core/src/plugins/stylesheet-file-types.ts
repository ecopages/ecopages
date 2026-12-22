import type { ProcessorAssetCapability } from './processor.ts';
import { extensionsOfPattern } from './stylesheet-kinds.ts';

/**
 * The types of the stylesheet extensions a Processor declares: the CSS string for `.<ext>` and, when the capability sets
 * `cssModules`, the class map for `.module.<ext>`.
 *
 * @remarks
 * Core ships the declarations of `.css` and `.module.css` itself (`css-imports.d.ts`), so they are left out.
 */
export function stylesheetFileTypes(capabilities: readonly ProcessorAssetCapability[]): Record<string, string> {
	const types: Record<string, string> = {};
	for (const { kind, extensions = [], cssModules } of capabilities) {
		if (kind !== 'stylesheet') continue;
		for (const extension of extensions.flatMap(extensionsOfPattern)) {
			if (extension === '.css') continue;
			types[extension] ??= 'const styles: string;\nexport default styles;';
			if (!cssModules) continue;
			types[`.module${extension}`] =
				'const classes: { readonly [key: string]: string };\nexport default classes;';
		}
	}
	return types;
}
