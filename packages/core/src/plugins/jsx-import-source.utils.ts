import type { EcoPagesAppConfig } from '../config/internal-types.ts';

export function createJsxImportSourcePragma(jsxImportSource: string): string {
	return `/** @jsxImportSource ${jsxImportSource} */\n`;
}

/**
 * The JSX runtime a module names in a `@jsxImportSource` pragma: a block comment before its first code.
 *
 * @remarks
 * Any other mention is text, such as one in the documentation of a component or in a `//` line.
 */
export function readJsxImportSourcePragma(source: string): string | undefined {
	const leadingComment = /\s*(?:\/\/.*|\/\*([\s\S]*?)\*\/)/y;
	for (let comment = leadingComment.exec(source); comment; comment = leadingComment.exec(source)) {
		const runtime = /@jsxImportSource\s+(\S+)/.exec(comment[1] ?? '')?.[1];
		if (runtime) return runtime;
	}
	return undefined;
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
