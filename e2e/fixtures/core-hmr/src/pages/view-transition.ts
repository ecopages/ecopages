import type { PageProps } from '@ecopages/core';
import { eco } from '@ecopages/core';
import { BaseLayout } from '../layouts/base-layout';

export default eco.page<PageProps>({
	dependencies: {
		stylesheets: ['./view-transition.css'],
		components: [BaseLayout],
	},
	render: () => `${BaseLayout({ children: '<a href="?first">first</a> <a href="?second">second</a>' })}`,
});
