import type { PageProps } from '@ecopages/core';
import { eco } from '@ecopages/core';
import { BaseLayout } from '../layouts/base-layout';

export default eco.page<PageProps>({
	dependencies: {
		scripts: ['../lib/late-import/opener.script.ts'],
		components: [BaseLayout],
	},
	render: () => `${BaseLayout({ children: '<button data-testid="late-import">closed</button>' })}`,
});
