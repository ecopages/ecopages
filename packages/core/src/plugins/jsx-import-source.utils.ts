import type { EcoPagesAppConfig } from '../config/internal-types.ts';

export function createJsxImportSourcePragma(jsxImportSource: string): string {
	return `/** @jsxImportSource ${jsxImportSource} */\n`;
}

/** The JSX runtime a module names in its leading `@jsxImportSource` pragma, ignoring mentions further down. */
export function readJsxImportSourcePragma(source: string): string | undefined {
	return /^\s*\/\*[\s\S]*?@jsxImportSource\s+(\S+)[\s\S]*?\*\//.exec(source)?.[1];
}

export function isJsxSourceExtension(extension: string): boolean {
	return extension.endsWith('.tsx') || extension.endsWith('.jsx');
}

export function filterJsxSourceExtensions(extensions: string[]): string[] {
	return extensions.filter(isJsxSourceExtension);
}

export function collectJsxExtensions(
	integrations: NonNullable<EcoPagesAppConfig['integrations']>,
	options?: { excludeIntegrationName?: string },
): string[] {
	return integrations
		.filter((integration) => integration.jsxImportSource)
		.filter((integration) => integration.name !== options?.excludeIntegrationName)
		.flatMap((integration) => filterJsxSourceExtensions(integration.extensions));
}
