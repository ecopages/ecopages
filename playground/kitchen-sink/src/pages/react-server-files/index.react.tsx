/** @jsxImportSource react */
import { join } from 'node:path';
import { eco } from '@ecopages/core';
import { buildPagesTreeSnapshot } from './tree.server';
import { ReactPlaygroundLayout } from '@/layouts/react-playground-layout.react';
import { getPageTestId } from '@/data/primary-links';
import type { ReactNode } from 'react';

type ReactServerFilesPageProps = {
	scannedDir: string;
	fileCount: number;
	routeFiles: string[];
	tree: string;
};

export default eco.page<ReactServerFilesPageProps, ReactNode>({
	layout: ReactPlaygroundLayout,
	dependencies: {
		stylesheets: ['../docs.css'],
	},
	props: async ({ appConfig }) => {
		return await buildPagesTreeSnapshot(join(appConfig.rootDir, appConfig.srcDir, appConfig.pagesDir));
	},
	metadata: () => ({
		title: 'React Server Files',
		description:
			'React route proving that .server.ts helpers and @ecopages/file-system stay on the server while the browser receives serialized props.',
	}),
	render: ({ fileCount, routeFiles, scannedDir, tree }) => (
		<div className="page" data-testid={getPageTestId('/react-server-files')}>
			<section className="docs-page__prose">
				<h1>Server-only file tree</h1>
				<p>
					This route gets its data from <code>tree.server.ts</code>, which imports{' '}
					<code>@ecopages/file-system</code> and scans <code>{scannedDir}</code> before render.
				</p>
				<p>
					The browser should only receive the serialized tree and route props. The server helper itself should
					never appear in the shipped page module.
				</p>
			</section>

			<div className="grid gap-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
				<section className="page-section">
					<h2 className="section-title">Filesystem snapshot</h2>
					<dl className="space-y-3 text-sm leading-6">
						<div>
							<dt className="label">Scanned directory</dt>
							<dd className="font-mono break-all">{scannedDir}</dd>
						</div>
						<div>
							<dt className="label">File count</dt>
							<dd className="font-mono">{fileCount}</dd>
						</div>
					</dl>
					<p className="label">Route files</p>
					<ul className="space-y-1">
						{routeFiles.map((file) => (
							<li key={file} className="font-mono text-xs break-all">
								{file}
							</li>
						))}
					</ul>
				</section>

				<section className="page-section min-w-0">
					<h2 className="section-title">Generated tree</h2>
					<pre className="overflow-x-auto rounded-md bg-background-accent p-4 text-xs leading-5 text-on-background-accent">
						<code>{tree}</code>
					</pre>
				</section>
			</div>
		</div>
	),
});
