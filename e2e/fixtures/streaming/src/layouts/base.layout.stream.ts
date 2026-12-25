import { eco, type LayoutProps } from '@ecopages/core';

/** A Layout for Pages of every Integration, so its `children` can be any element type. */
export const BaseLayout = eco.layout<string, LayoutProps<unknown>>({
	render: ({ children }) =>
		`<header><a href="/" data-testid="nav-home">Home</a> <a href="/report" data-testid="nav-report">Report</a></header><main>${children}</main>`,
});
