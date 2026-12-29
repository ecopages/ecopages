declare module '*.mdx' {
	import type { EcoComponent, EcoComponentConfig, GetMetadata } from '@ecopages/core';
	import type { JSX } from '@solidjs/web';

	const MDXComponent: EcoComponent<Record<string, unknown>, JSX.Element>;
	export const config: EcoComponentConfig | undefined;
	export const getMetadata: GetMetadata | undefined;
	export default MDXComponent;
}
