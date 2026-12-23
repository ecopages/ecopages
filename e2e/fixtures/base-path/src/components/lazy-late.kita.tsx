import { eco } from '@ecopages/core';
import { AutoSuspense } from '@kitajs/html/suspense';
import { waitFor } from '@/lib/gates';

async function Content({ request }: { request: string | undefined }) {
	await waitFor(request, 'lazy');
	return <button data-testid="lazy">lazy content</button>;
}

/** The root is a boundary, so core's lazy trigger has to move from the fallback wrapper to the late content. */
export const LazyLate = eco.component<{ request: string | undefined }, JSX.Element>({
	dependencies: {
		scripts: [{ src: './lazy-late.script.ts', lazy: { 'on:interaction': 'click' } }],
	},
	render: ({ request }) => (
		<AutoSuspense fallback={<p data-testid="lazy-fallback">Loading lazy</p>}>
			<Content request={request} />
		</AutoSuspense>
	),
});
