import type { JsxRenderable } from '@ecopages/jsx';
import type { DocsCrumb } from '@ecopages/docs-kit/components';
import type { DocsPageLayoutOptions } from '@ecopages/docs-kit/page';
import { RuiChip } from '@ecopages/radiant-ui/chip';
import { frameworkVersion } from '@/lib/framework-version';

/** The framework version beside the header's brand, from wide screens up. */
export const VersionChip = (): JsxRenderable => (
	<RuiChip variant="default" class="max-md:hidden">
		{frameworkVersion}
	</RuiChip>
);

/** The crumb every breadcrumb trail of the site starts with. */
export const HOME_CRUMB: DocsCrumb = { label: 'Home', href: '/' };

/** What every layout of the site adds to the kit's: the home crumb and the version chip. */
export const siteLayout = {
	home: HOME_CRUMB,
	slots: { afterBrand: () => <VersionChip /> },
} satisfies DocsPageLayoutOptions;
