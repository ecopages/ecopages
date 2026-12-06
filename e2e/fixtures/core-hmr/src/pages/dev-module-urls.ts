import type { PageProps } from '@ecopages/core';
import { eco } from '@ecopages/core';
import { BaseLayout } from '../layouts/base-layout';

export default eco.page<PageProps>({
	dependencies: {
		scripts: ['../lib/dev-module-urls/read-modules.script.ts'],
		components: [BaseLayout],
	},
	render: () => `${BaseLayout({ children: '<p data-testid="dev-module-urls"></p>' })}`,
});
