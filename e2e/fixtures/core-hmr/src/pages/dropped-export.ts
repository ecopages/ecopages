import type { PageProps } from '@ecopages/core';
import { eco } from '@ecopages/core';
import { BaseLayout } from '../layouts/base-layout';

export default eco.page<PageProps>({
	dependencies: {
		scripts: ['../lib/dropped-export/reader.script.ts'],
		components: [BaseLayout],
	},
	render: () => `${BaseLayout({ children: '<p data-testid="dropped-export"></p>' })}`,
});
