import type { ProcessorAssetCapability } from './processor.ts';
import { extensionsOfPattern } from './stylesheet-kinds.ts';

/**
 * Builds the ambient module declarations of the stylesheet extensions a Processor declares, for the app's
 * types entry.
 *
 * @remarks
 * Core ships the declarations of `.css` and `.module.css` itself (`css-imports.d.ts`), so they are left out; the
 * result is empty when no stylesheet capability declares another extension. For each extension `*.<ext>` declares
 * the CSS string, and, when the capability sets `cssModules`, `*.module.<ext>` declares the class map. The module
 * pattern comes first because TypeScript takes the first of two patterns that match a specifier alike.
 */
export function serializeStylesheetModuleDeclarations(capabilities: readonly ProcessorAssetCapability[]): string {
	const declarations = new Map<string, boolean>();
	for (const capability of capabilities) {
		if (capability.kind !== 'stylesheet') continue;
		for (const extension of (capability.extensions ?? []).flatMap(extensionsOfPattern)) {
			if (extension === '.css') continue;
			declarations.set(extension, declarations.get(extension) === true || capability.cssModules === true);
		}
	}
	return [...declarations]
		.map(([extension, cssModules]) => {
			const classes = cssModules
				? `declare module '*.module${extension}' {\n\tconst classes: { readonly [key: string]: string };\n\texport default classes;\n}\n\n`
				: '';
			return `${classes}declare module '*${extension}' {\n\tconst styles: string;\n\texport default styles;\n}\n`;
		})
		.join('\n');
}
