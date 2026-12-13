import type { ServeIntegration, ServeIntegrationDescriptor } from '../plugins/integration-plugin.ts';
import type { EcoPagesUserConfig } from '../config/user-config-types.ts';
import type { StylesheetKindsData } from '../plugins/stylesheet-kinds.ts';
import type { PageFormat } from '../utils/page-format.ts';

/** The serve projection `ecopages build` emits beside `app.mjs`, which a production start loads instead of the config. */
export const SERVE_CONFIG_FILENAME = 'eco.serve.mjs';

/** The config fields a production start reads, which `eco.serve.mjs` records as data. */
export const SERVE_CONFIG_FIELDS = [
	'baseUrl',
	'basePath',
	'srcDir',
	'pagesDir',
	'includesDir',
	'publicDir',
	'workDir',
	'maxRequestBodySize',
	'trustProxy',
	'allowedHosts',
	'csrf',
	'headers',
	'defaultMetadata',
	'cache',
] as const satisfies readonly (keyof EcoPagesUserConfig)[];

/**
 * The data of `eco.serve.mjs`: the serve fields of the config the build finalized, each Integration's serve module
 * with its options, and the stylesheet kinds of its Processors.
 *
 * @remarks
 * Every value is JSON, except a `maxRequestBodySize` of `Infinity`. Directories are relative to the app root, as the
 * config sets them; `distDir` is the folder that holds the graph.
 */
export type ServeConfigData = Pick<EcoPagesUserConfig, (typeof SERVE_CONFIG_FIELDS)[number]> & {
	/** The app root, relative to the graph's folder. */
	rootFromGraph: string;
	/** Each Integration's serve module and JSON options, in config order. */
	integrations: ServeIntegrationDescriptor[];
	/** The stylesheet kinds the build's Processors declare, which a start, with no Processor, classifies by. */
	stylesheets: StylesheetKindsData;
	/** The build's `sitemapPath`: a start has no `sitemap` config to derive it from. */
	sitemapPath: string | null;
	/** The build's `build.pageFormat`, which a start's redirects and `toPagePath()` follow. */
	pageFormat: PageFormat;
};

/**
 * What `eco.serve.mjs`'s default export, `createServeConfig()`, returns: the data, and the serve half each Integration's
 * `./serve` entry built from its options, in the order of `data.integrations`.
 */
export type ServeConfig = {
	data: ServeConfigData;
	integrations: ServeIntegration<unknown>[];
};
