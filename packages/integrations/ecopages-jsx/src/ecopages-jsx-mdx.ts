import type { EcoComponent, EcoComponentConfig, EcoFunctionComponent, EcoPageFile, GetMetadata } from '@ecopages/core';
import { ensurePageConfigLayouts, moveMdxMetadataOntoPage } from '@ecopages/core/integration';
import type { JsxRenderable } from '@ecopages/jsx';

export type AsyncEcoComponent<P = Record<string, unknown>, R = JsxRenderable> = EcoFunctionComponent<P, R | Promise<R>>;

type AsyncEcoPageComponent = AsyncEcoComponent<Record<string, unknown>> & { metadata?: GetMetadata };

export type EcopagesJsxMdxPageModule = Omit<
	EcoPageFile<{
		config?: EcoComponentConfig;
		layout?: EcoComponent;
		getMetadata?: GetMetadata;
	}>,
	'default'
> & { default: AsyncEcoPageComponent };

export const isMdxFile = (filePath: string, extensions: string[]): boolean => {
	return extensions.some((ext) => filePath.endsWith(ext));
};

export const normalizeMdxPageModule = (file: string, module: EcopagesJsxMdxPageModule): EcopagesJsxMdxPageModule => {
	if (typeof module.default !== 'function') {
		throw new TypeError('MDX file must export a callable default component.');
	}

	const Page = module.default;
	const attributedConfig = module.config ?? Page.config;
	if (!attributedConfig?.identity) {
		throw new Error(
			`[ecopages] MDX page "${file}" is missing component identity; the MDX loader must attribute it.`,
		);
	}

	if (module.layout && !(attributedConfig.layouts && attributedConfig.layouts.length > 0)) {
		(attributedConfig as EcoComponentConfig & { layout?: EcoComponent }).layout = module.layout;
	}

	ensurePageConfigLayouts(attributedConfig);
	const wrappedPage: AsyncEcoPageComponent = async (props: Record<string, unknown>) => await Page(props);

	wrappedPage.config = attributedConfig;

	if (Page.metadata) {
		wrappedPage.metadata = Page.metadata;
	}

	return moveMdxMetadataOntoPage({
		...module,
		default: wrappedPage,
		config: attributedConfig,
	}) as EcopagesJsxMdxPageModule;
};
