import type { DefineDocsOptions } from '@ecopages/docs-kit/config';
import { createDocsUrls } from '@ecopages/docs-kit/urls';
import { DOCS_SECTION_CONFIG } from './content/docs';
import { SITE_DESCRIPTION, SITE_NAME } from './lib/docs/site-meta';

/**
 * The docs options Pages read too: sections and features.
 *
 * @remarks
 * `src/docs.config.ts` builds the site from them with `defineDocs()`, which loads MDX tooling, so a Page that needs a
 * docs URL imports {@link docsUrls} from here instead, and a start never loads that tooling. Absolute URLs use the
 * app's `baseUrl`, which `llms.txt` and each Page read from `appConfig`.
 */
export const docsSite = {
	sections: DOCS_SECTION_CONFIG,
	features: {
		markdownTwin: true,
		llmsTxt: {
			title: SITE_NAME,
			summary: SITE_DESCRIPTION,
			preambleFile: 'content/llms-preamble.md',
		},
	},
} as const satisfies Pick<DefineDocsOptions, 'sections' | 'features'>;

/** The URLs of docs pages and their Markdown twins, the ones `docs.urls` builds. */
export const docsUrls = createDocsUrls(docsSite);
