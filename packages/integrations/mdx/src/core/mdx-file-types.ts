/** What a compiled MDX file exports when its JSX renders to an Ecopages Component: the body of its `declare module`. */
export const MDX_COMPONENT_FILE_TYPE = `import type { EcoComponent, EcoComponentConfig, GetMetadata } from '@ecopages/core';

const MDXComponent: EcoComponent<Record<string, unknown>>;
export const config: EcoComponentConfig | undefined;
export const getMetadata: GetMetadata | undefined;
export default MDXComponent;`;

/** Gives every extension in `extensions` the type `body`, for `AppTypes.fileTypes`. */
export function mdxFileTypes(extensions: readonly string[], body = MDX_COMPONENT_FILE_TYPE): Record<string, string> {
	return Object.fromEntries(extensions.map((extension) => [extension, body]));
}
