import type { JsxRenderable } from '@ecopages/jsx';
import { DocsSearchPalette } from '@ecopages/docs-kit/layouts';
import { RuiChip } from '@ecopages/radiant-ui/chip';
import { docs } from '@/docs.config';
import { frameworkVersion } from '@/lib/framework-version';

/** The framework version beside the header's brand, from wide screens up. */
export const VersionChip = (): JsxRenderable => (
	<RuiChip variant="default" class="max-md:hidden">
		{frameworkVersion}
	</RuiChip>
);

/** The header's search over the docs and the developer pages, which share one index. */
export const SiteSearch = (): JsxRenderable => (
	<DocsSearchPalette docs={docs} recentStorageKey="ecopages-docs:search" groupBy="section" />
);
