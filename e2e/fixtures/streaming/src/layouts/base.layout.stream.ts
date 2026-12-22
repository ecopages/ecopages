import { eco, type LayoutProps } from '@ecopages/core';

export const BaseLayout = eco.layout({
	render: ({ children }: LayoutProps<string>) =>
		`<header><a href="/" data-testid="nav-home">Home</a> <a href="/report" data-testid="nav-report">Report</a></header><main>${children}</main>`,
});
