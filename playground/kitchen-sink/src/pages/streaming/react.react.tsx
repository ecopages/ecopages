/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import { Suspense, use, type ReactNode } from 'react';
import { ReactCounter } from '@/components/react-counter.react';
import { holdContent, isServer } from '@/data/streaming-gates';
import { ReactPlaygroundLayout } from '@/layouts/react-playground-layout.react';

/**
 * @remarks
 * The browser does not suspend: it has the content already, and a promise made while rendering would suspend it again.
 */
function WhenReady({ after, children }: { after: Promise<void>; children: ReactNode }) {
	if (isServer) use(after);
	return children;
}

export default eco.page<object, ReactNode>({
	layout: ReactPlaygroundLayout,
	cache: 'dynamic',
	stream: true,
	dependencies: { components: [ReactCounter] },
	metadata: () => ({ title: 'React streaming', description: 'Suspense on a streamed React Page.' }),
	render: ({ query }) => (
		<div className="page" data-testid="page-streaming-react">
			<h1 className="page-title">React streaming</h1>
			<section className="page-section">
				<h2 className="section-title">In the first bytes</h2>
				<p className="page-lead">This counter is sent with the shell and works once the Page hydrates.</p>
				<div className="card" data-testid="stream-shell">
					<ReactCounter />
				</div>
			</section>
			<section className="page-section">
				<h2 className="section-title">Inside Suspense</h2>
				<p className="page-lead">The report and its counter arrive late. The Page hydrates after them.</p>
				<Suspense
					fallback={
						<p className="card animate-pulse text-muted" data-testid="stream-report-fallback">
							Loading the report
						</p>
					}
				>
					<WhenReady after={holdContent(query, 'report', 1200)}>
						<section className="card space-y-3" data-testid="stream-report">
							<p>Report: all stations answered</p>
							<ReactCounter />
						</section>
					</WhenReady>
				</Suspense>
			</section>
		</div>
	),
});
