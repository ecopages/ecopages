import { eco } from '@ecopages/core';
import type { Children } from '@kitajs/html';
import { AutoSuspense } from '@kitajs/html/suspense';
import { FailingCounter } from '../components/failing-counter.react.tsx';
import { waitFor } from '../lib/gates.ts';

/** `content` once the spec opens the gate `name`. */
async function After({ gate, name, children }: { gate?: string | string[]; name: string; children: Children }) {
	await waitFor(gate, name);
	return <>{children}</>;
}

export default eco.page({
	cache: 'dynamic',
	stream: true,
	dependencies: { components: [FailingCounter] },
	metadata: () => ({ title: 'dropped', description: 'dropped' }),
	render: ({ query }) => (
		<section>
			<AutoSuspense fallback={<p data-testid="lost-fallback">Loading lost</p>}>
				<After gate={query?.gate} name="lost">
					<p data-testid="lost">Lost content</p>
					<AutoSuspense fallback={<p data-testid="nested-fallback">Loading nested</p>}>
						<After gate={query?.gate} name="nested">
							<p data-testid="nested">Nested content</p>
						</After>
					</AutoSuspense>
					{FailingCounter({}) as 'safe'}
				</After>
			</AutoSuspense>
			<AutoSuspense fallback={<p data-testid="last-fallback">Loading last</p>}>
				<After gate={query?.gate} name="last">
					<p data-testid="last">Last content</p>
				</After>
			</AutoSuspense>
		</section>
	),
});
